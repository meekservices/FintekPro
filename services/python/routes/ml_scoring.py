"""
AI ML Scoring Engine — scikit-learn GradientBoostingRegressor
py-sklearn-v2-54feat

Replaces the TypeScript Decision Stump Ensemble with:
  - sklearn GradientBoostingRegressor with cross-validated hyperparameters
  - Per-asset-class models with in-memory caching (1-hour TTL)
  - Feature importance + SHAP-style contribution decomposition
  - Regime-conditioned scoring overlay

Endpoints:
  POST /api/ml/train        — train/retrain model for an asset class from DB
  POST /api/ml/score        — score a list of assets
  GET  /api/ml/model-info   — cached model metadata + feature importances
  POST /api/ml/cross-validate — k-fold CV report
"""

from fastapi import APIRouter, Depends, Body, Query
from auth import verify_token, TokenPayload
from database import db_conn
import numpy as np
import pandas as pd
from sklearn.ensemble import GradientBoostingRegressor
from sklearn.impute import SimpleImputer
from sklearn.preprocessing import StandardScaler
from sklearn.model_selection import TimeSeriesSplit, cross_validate as sklearn_cross_validate
from sklearn.metrics import r2_score, mean_squared_error
from sklearn.pipeline import make_pipeline
import time
import json
from typing import List, Optional

router = APIRouter(prefix="/api/ml", tags=["ml-scoring"])

ENGINE_VERSION = "py-sklearn-v2-54feat"

# Synchronized 1:1 with FintekPro/server/services/ai-ml-scoring-engine.ts (54 institutional features)
FEATURE_KEYS = [
    # Valuation (10)
    "pe", "forwardPe", "pegRatio", "pbRatio", "evToEbitda",
    "priceToSales", "dividendYield", "dividendPayout", "fairValueUpsidePct", "yield",
    # Profitability & Quality (8)
    "roe", "roce", "roa", "operatingMargin", "netProfitMargin",
    "grossMargin", "piotroskiScore", "qualityScore",
    # Solvency & Cash Flow (7)
    "debtToEquity", "currentRatio", "quickRatio", "interestCoverage",
    "freeCashFlowPerShare", "ocfToNetIncome", "fcfYieldPct",
    # Multi-Horizon Growth (6)
    "revenueGrowth", "earningsGrowth", "revenueGrowth3Y", "earningsGrowth3Y",
    "growthScore", "eps",
    # Price & Benchmark-Relative Momentum (11)
    "return1W", "return1M", "return3M", "return6M", "returns1y",
    "return2Y", "returns3y", "return5Y", "returnYTD",
    "returnVsNifty1Y", "returnVsSector1Y",
    # Risk, Volatility & Technical Microstructure (7)
    "volatility", "beta", "sharpeRatio", "sortinoRatio1Y",
    "maxDrawdown1Y", "rsi", "vcpScore",
    # Composite & 5-Pillar Financial Health (5)
    "financialHealthScore", "relativeValueHealth", "cashFlowHealth",
    "profitabilityHealth", "confidenceScore",
]
ASSET_CLASSES = [
    "listed_stocks", "mutual_funds", "bonds", "unlisted", "pre_ipo",
    "global_stocks", "etfs", "reits_invits", "fixed_deposits", "sgb",
    "derivatives", "commodities", "currency_derivatives",
]

MODEL_CACHE: dict = {}
CACHE_TTL_S = 3600


def _cache_key(asset_class: str) -> str:
    return f"gbr_{asset_class}"


def _is_stale(key: str) -> bool:
    if key not in MODEL_CACHE:
        return True
    return (time.time() - MODEL_CACHE[key]["trained_at"]) > CACHE_TTL_S


async def train_model_internal(
    asset_class: str = "all",
    max_samples: int = 5000,
    n_estimators: int = 200,
    max_depth: int = 4,
    learning_rate: float = 0.05,
    n_folds: int = 5,
) -> dict:
    """
    Core training logic shared by the HTTP endpoint and the boot-time auto-trainer.
    Returns a result dict; callers check for 'error' key on failure.
    """
    try:
        async with db_conn() as conn:
            rows = await conn.fetch(
                """
                SELECT category, return_pct, confidence_score, key_metrics
                FROM daily_picks
                WHERE status IN ('target_hit', 'stoploss_hit', 'expired')
                  AND return_pct IS NOT NULL
                  AND ($1 = 'all' OR category::text = $1)
                ORDER BY reco_date DESC
                LIMIT $2
                """,
                asset_class, max_samples,
            )

        if not rows or len(rows) < 20:
            return {"error": f"Insufficient training data: {len(rows) if rows else 0} samples (need ≥ 20)"}

        records = []
        for row in rows:
            try:
                metrics = dict(row["key_metrics"]) if row["key_metrics"] else {}
                feat = {}
                for k in FEATURE_KEYS:
                    v = metrics.get(k)
                    if v is not None and not (isinstance(v, float) and np.isnan(v)):
                        feat[k] = float(v)
                if row["confidence_score"] is not None:
                    feat["confidenceScore"] = float(row["confidence_score"])
                if len(feat) < 2:
                    continue
                feat["_target"] = float(row["return_pct"])
                feat["_category"] = str(row["category"])
                records.append(feat)
            except Exception:
                continue

        if len(records) < 20:
            return {"error": f"Only {len(records)} usable samples after feature extraction (need ≥ 20)"}

        df = pd.DataFrame(records)
        available_features = [f for f in FEATURE_KEYS if f in df.columns and df[f].notna().sum() > 5]
        if not available_features:
            return {"error": "No usable features found in training data"}

        # Sort chronologically ascending for zero-leakage TimeSeriesSplit CV
        df_sorted = df.iloc[::-1].reset_index(drop=True)
        X_raw = df_sorted[available_features].apply(pd.to_numeric, errors="coerce").values
        y = df_sorted["_target"].values

        base_gbr = GradientBoostingRegressor(
            n_estimators=n_estimators,
            max_depth=max_depth,
            learning_rate=learning_rate,
            subsample=0.8,
            random_state=42,
            validation_fraction=0.1,
            n_iter_no_change=20,
            tol=1e-4,
        )
        cv_pipeline = make_pipeline(
            SimpleImputer(strategy="mean"),
            StandardScaler(),
            base_gbr,
        )

        n_splits = max(2, min(n_folds, len(records) // 5))
        tscv = TimeSeriesSplit(n_splits=n_splits)
        cv_out  = sklearn_cross_validate(
            cv_pipeline, X_raw, y, cv=tscv, scoring=["r2", "neg_mean_squared_error"]
        )
        cv_r2   = cv_out["test_r2"]
        cv_rmse = np.sqrt(-cv_out["test_neg_mean_squared_error"])

        X_scaled, scaler, means = _impute_and_scale(df_sorted, available_features)
        model = GradientBoostingRegressor(
            n_estimators=n_estimators,
            max_depth=max_depth,
            learning_rate=learning_rate,
            subsample=0.8,
            random_state=42,
            validation_fraction=0.1,
            n_iter_no_change=20,
            tol=1e-4,
        )
        model.fit(X_scaled, y)

        y_pred           = model.predict(X_scaled)
        train_r2         = float(r2_score(y, y_pred))
        train_rmse       = float(np.sqrt(mean_squared_error(y, y_pred)))
        directional_acc  = float(np.mean(np.sign(y_pred) == np.sign(y)))
        importance_dict  = {f: round(float(imp), 6)
                            for f, imp in zip(available_features, model.feature_importances_)}

        MODEL_CACHE[_cache_key(asset_class)] = {
            "model":         model,
            "scaler":        scaler,
            "feature_cols":  available_features,
            "feature_means": means,
            "asset_class":   asset_class,
            "trained_at":    time.time(),
            "metadata": {
                "assetClass":          asset_class,
                "sampleSize":          len(records),
                "features":            available_features,
                "nEstimators":         int(model.n_estimators_),
                "maxDepth":            max_depth,
                "learningRate":        learning_rate,
                "trainR2":             round(train_r2, 4),
                "trainRmse":           round(train_rmse, 4),
                "cvR2Mean":            round(float(cv_r2.mean()), 4),
                "cvR2Std":             round(float(cv_r2.std()), 4),
                "cvRmseMean":          round(float(cv_rmse.mean()), 4),
                "directionalAccuracy": round(directional_acc, 4),
                "featureImportances":  importance_dict,
                "modelVersion":          ENGINE_VERSION,
                "engine_version":        ENGINE_VERSION,
                "calculation_timestamp": pd.Timestamp.now().isoformat(),
                "trainedAt":             pd.Timestamp.now().isoformat(),
            },
        }

        return {
            "success":               True,
            "assetClass":            asset_class,
            "sampleSize":            len(records),
            "features":              available_features,
            "trainR2":               round(train_r2, 4),
            "trainRmse":             round(train_rmse, 4),
            "cvR2":                  {"mean": round(float(cv_r2.mean()), 4), "std": round(float(cv_r2.std()), 4)},
            "cvRmse":                {"mean": round(float(cv_rmse.mean()), 4)},
            "directionalAccuracy":   round(directional_acc, 4),
            "featureImportances":    importance_dict,
            "nEstimatorsActual":     int(model.n_estimators_),
            "modelVersion":          ENGINE_VERSION,
            "engine_version":        ENGINE_VERSION,
            "calculation_timestamp": pd.Timestamp.now().isoformat(),
        }

    except Exception as e:
        return {"error": str(e)}


def _impute_and_scale(df: pd.DataFrame, feature_cols: List[str],
                      scaler: Optional[StandardScaler] = None,
                      means: Optional[dict] = None) -> tuple:
    X = df.reindex(columns=feature_cols).copy()
    for col in feature_cols:
        X[col] = pd.to_numeric(X[col], errors="coerce")
    if means is None:
        fill_means = X.mean().fillna(0.0).to_dict()
    else:
        fill_means = {col: float(means.get(col, 0.0)) for col in feature_cols}
    X = X.fillna(fill_means)
    if scaler is None:
        scaler = StandardScaler()
        X_scaled = scaler.fit_transform(X)
    else:
        X_scaled = scaler.transform(X)
    return X_scaled, scaler, fill_means


def _feature_contributions(model: GradientBoostingRegressor,
                            scaler: StandardScaler,
                            x_raw: pd.Series,
                            feature_cols: List[str],
                            means: dict) -> dict:
    """
    Mean-ablation contribution on z-score standardized space matching model.fit(X_scaled).
    """
    x_filled = {}
    for f in feature_cols:
        val = pd.to_numeric(x_raw.get(f, np.nan), errors="coerce")
        x_filled[f] = float(means.get(f, 0.0) if np.isnan(val) else val)
    x_arr = np.array([x_filled[f] for f in feature_cols]).reshape(1, -1)
    x_scaled = scaler.transform(x_arr)

    base_pred = float(model.predict(x_scaled)[0])
    contributions = {}
    for i, feat in enumerate(feature_cols):
        x_mod = x_scaled.copy()
        x_mod[0, i] = 0.0  # z-score = 0 corresponds to training sample mean
        ablated = float(model.predict(x_mod)[0])
        contributions[feat] = round(base_pred - ablated, 6)

    return contributions


@router.post("/train")
async def train_model(
    payload: dict = Body(...),
    token: TokenPayload = Depends(verify_token),
):
    """
    Train / retrain GradientBoostingRegressor for an asset class.
    Reads completed daily_picks from DB as training data.

    Input:
      assetClass:     str   (default 'all')
      maxSamples:     int   (default 5000)
      nEstimators:    int   (default 200)
      maxDepth:       int   (default 4)
      learningRate:   float (default 0.05)
      nFolds:         int   (default 5)
      targetDays:     int   (return horizon days, informational)
    """
    if token.role not in ("admin", "agent"):
        return {"error": "Admin or agent role required"}

    result = await train_model_internal(
        asset_class=payload.get("assetClass", "all"),
        max_samples=int(payload.get("maxSamples", 5000)),
        n_estimators=int(payload.get("nEstimators", 200)),
        max_depth=int(payload.get("maxDepth", 4)),
        learning_rate=float(payload.get("learningRate", 0.05)),
        n_folds=int(payload.get("nFolds", 5)),
    )
    if "error" in result and result["error"].startswith("Insufficient"):
        result["tip"] = "Run more daily picks to completion before training"
    return result


@router.post("/score")
async def score_assets(
    payload: dict = Body(...),
    token: TokenPayload = Depends(verify_token),
):
    """
    Score assets using cached GBR model.

    Input:
      assetClass: str
      assets: [{id, pe, returns1y, returns3y, volatility, sharpeRatio, yield, confidenceScore}]
      regime: str   (optional — 'bull'|'bear'|'sideways'|'high_vol' — applies confidence modifier)

    Returns: scored assets with predictedReturn, confidence, featureContributions.
    """
    try:
        asset_class = payload.get("assetClass", "all")
        assets = payload.get("assets", [])
        regime = payload.get("regime", "sideways")

        if not assets:
            return {"error": "Provide assets list"}

        key = _cache_key(asset_class)
        if key not in MODEL_CACHE:
            key = _cache_key("all")
        if key not in MODEL_CACHE:
            return {
                "error": "No trained model found. Call POST /api/ml/train first.",
                "assetClass": asset_class,
            }

        is_stale = _is_stale(key)
        if is_stale:
            retrain_class = MODEL_CACHE[key]["asset_class"]
            trained = await train_model_internal(asset_class=retrain_class)
            if "error" in trained and key not in MODEL_CACHE:
                return {"error": f"Model cache stale and retrain failed: {trained['error']}", "assetClass": asset_class}
            is_stale = _is_stale(key)

        entry = MODEL_CACHE[key]
        model = entry["model"]
        scaler = entry["scaler"]
        feature_cols = entry["feature_cols"]
        means = entry["feature_means"]

        df = pd.DataFrame(assets)
        asset_ids = df.get("id", pd.Series(range(len(df)))).tolist() if "id" in df.columns else list(range(len(df)))

        X_scaled, _, _ = _impute_and_scale(df, feature_cols, scaler=scaler, means=means)
        predictions = model.predict(X_scaled)

        regime_conf_mod = {"bull": 0, "bear": -10, "sideways": -5, "high_vol": -15}.get(regime, 0)

        results = []
        for i, (asset_id, pred) in enumerate(zip(asset_ids, predictions)):
            feat_row = df.iloc[i]
            contributions = _feature_contributions(model, scaler, feat_row, feature_cols, means)

            r2 = float(entry["metadata"].get("cvR2Mean", 0))
            pred_magnitude = abs(float(pred))
            confidence = min(95, max(10, round(
                30 + r2 * 40 + min(pred_magnitude * 200, 25) + regime_conf_mod
            )))

            results.append({
                "id": asset_id,
                "predictedReturn": round(float(pred), 4),
                "confidence": confidence,
                "featureContributions": contributions,
                "regime": regime,
            })

        results.sort(key=lambda x: x["predictedReturn"], reverse=True)

        return {
            "assetClass":            asset_class,
            "scored":                len(results),
            "regime":                regime,
            "stale":                 is_stale,
            "modelVersion":          ENGINE_VERSION,
            "engine_version":        ENGINE_VERSION,
            "calculation_timestamp": pd.Timestamp.now().isoformat(),
            "cachedModelR2":         entry["metadata"].get("cvR2Mean"),
            "results":               results,
        }

    except Exception as e:
        return {"error": str(e)}


@router.get("/model-info")
async def model_info(
    assetClass: str = Query("all"),
    token: TokenPayload = Depends(verify_token),
):
    """Return metadata for the cached model for an asset class."""
    key = _cache_key(assetClass)
    if key not in MODEL_CACHE:
        return {"error": "No model cached. Call POST /api/ml/train first.", "assetClass": assetClass}

    entry = MODEL_CACHE[key]
    age_minutes = round((time.time() - entry["trained_at"]) / 60, 1)
    return {
        "assetClass": assetClass,
        "cacheAgeMinutes": age_minutes,
        "stale": _is_stale(key),
        **entry["metadata"],
    }


@router.post("/cross-validate")
async def cross_validate(
    payload: dict = Body(...),
    token: TokenPayload = Depends(verify_token),
):
    """
    Run k-fold cross-validation and return detailed per-fold metrics.
    Same data loading as /train but returns fold-level breakdown.
    """
    if token.role not in ("admin", "agent"):
        return {"error": "Admin or agent role required"}

    try:
        asset_class = payload.get("assetClass", "all")
        n_folds = int(payload.get("nFolds", 5))

        async with db_conn() as conn:
            rows = await conn.fetch(
                """
                SELECT category, return_pct, confidence_score, key_metrics
                FROM daily_picks
                WHERE status IN ('target_hit', 'stoploss_hit', 'expired')
                  AND return_pct IS NOT NULL
                  AND ($1 = 'all' OR category::text = $1)
                ORDER BY reco_date DESC
                LIMIT 5000
                """,
                asset_class,
            )

        if not rows or len(rows) < 20:
            return {"error": f"Insufficient data: {len(rows) if rows else 0} samples"}

        records = []
        for row in rows:
            try:
                metrics = dict(row["key_metrics"]) if row["key_metrics"] else {}
                feat = {}
                for k in FEATURE_KEYS:
                    v = metrics.get(k)
                    if v is not None and not (isinstance(v, float) and np.isnan(v)):
                        feat[k] = float(v)
                if row["confidence_score"] is not None:
                    feat["confidenceScore"] = float(row["confidence_score"])
                if len(feat) < 2:
                    continue
                feat["_target"] = float(row["return_pct"])
                records.append(feat)
            except Exception:
                continue

        if len(records) < 20:
            return {"error": f"Only {len(records)} usable samples after feature extraction (need ≥ 20)"}

        df_sorted = pd.DataFrame(records).iloc[::-1].reset_index(drop=True)
        available_features = [f for f in FEATURE_KEYS if f in df_sorted.columns and df_sorted[f].notna().sum() > 5]
        if not available_features:
            return {"error": "No usable features found in cross-validation data"}

        X_raw = df_sorted[available_features].apply(pd.to_numeric, errors="coerce").values
        y = df_sorted["_target"].values

        n_splits = max(2, min(n_folds, len(records) // 5))
        tscv = TimeSeriesSplit(n_splits=n_splits)
        fold_results = []
        for fold_i, (train_idx, test_idx) in enumerate(tscv.split(X_raw)):
            pipe = make_pipeline(
                SimpleImputer(strategy="mean"),
                StandardScaler(),
                GradientBoostingRegressor(n_estimators=200, max_depth=4, learning_rate=0.05,
                                          subsample=0.8, random_state=42),
            )
            pipe.fit(X_raw[train_idx], y[train_idx])
            y_pred = pipe.predict(X_raw[test_idx])
            fold_r2 = float(r2_score(y[test_idx], y_pred))
            fold_rmse = float(np.sqrt(mean_squared_error(y[test_idx], y_pred)))
            fold_dir = float(np.mean(np.sign(y_pred) == np.sign(y[test_idx])))
            fold_results.append({
                "fold": fold_i + 1,
                "trainSize": len(train_idx),
                "testSize": len(test_idx),
                "r2": round(fold_r2, 4),
                "rmse": round(fold_rmse, 4),
                "directionalAccuracy": round(fold_dir, 4),
            })

        avg_r2 = float(np.mean([f["r2"] for f in fold_results]))
        avg_rmse = float(np.mean([f["rmse"] for f in fold_results]))
        avg_da = float(np.mean([f["directionalAccuracy"] for f in fold_results]))

        return {
            "assetClass": asset_class,
            "totalSamples": len(records),
            "features": available_features,
            "nFolds": len(fold_results),
            "summary": {
                "avgR2": round(avg_r2, 4),
                "avgRmse": round(avg_rmse, 4),
                "avgDirectionalAccuracy": round(avg_da, 4),
            },
            "folds":                 fold_results,
            "modelVersion":          ENGINE_VERSION,
            "engine_version":        ENGINE_VERSION,
            "calculation_timestamp": pd.Timestamp.now().isoformat(),
        }

    except Exception as e:
        return {"error": str(e)}
