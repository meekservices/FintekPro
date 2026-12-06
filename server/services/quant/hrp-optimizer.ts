/**
 * @module hrp-optimizer
 * @description Institutional Hierarchical Risk Parity (HRP) Portfolio Optimizer (López de Prado, 2016).
 *
 * Purpose:
 *   Provides a matrix-inversion-free, numerically stable portfolio allocation engine
 *   for volatile regimes or ill-conditioned covariance matrices where classical MVO
 *   becomes unstable.
 *
 * Algorithm:
 *   1. Correlation distance matrix: d(i, j) = sqrt(0.5 * (1 - rho_ij))
 *   2. Deterministic single-linkage agglomerative hierarchical clustering
 *   3. Quasi-diagonalization (seriation) of the covariance matrix
 *   4. Recursive bisection using inverse-variance cluster weights
 *   5. Optional simplex-preserving maxWeight cap for SEBI concentration compliance
 *
 * GCR v1.0 Compliance:
 *   - 100% deterministic (zero randomness, deterministic tie-breaking by asset index)
 *   - Exposes `engine_version`, `calculation_timestamp`, `explainability`, and `telemetryBus` reporting
 *
 * @version 1.0.0
 */

import { withEngineEnvelopeSync, type EngineEnvelopeResult } from "../engine-envelope";

export const HRP_ENGINE_VERSION = "1.0.0";

export interface HrpInput {
  /** Asset symbols/identifiers aligned with covarianceMatrix */
  assets: string[];
  /** Annualized N x N covariance matrix (decimal variance, e.g. 0.04 = 20% vol^2) */
  covarianceMatrix: number[][];
  /** Optional single-asset weight cap in decimal (e.g. 0.25 for 25%; default 1.0) */
  maxWeight?: number;
  /** Optional deterministic ISO timestamp */
  calculationTimestamp?: string;
}

export interface HrpOutput {
  weights: Record<string, number>;
  weightsPct: Record<string, number>;
  orderedAssets: string[];
  portfolioVolatilityPct: number;
  effectiveAssetCount: number; // 1 / sum(w_i^2)
  maxWeightApplied: number;
}

interface ClusterNode {
  id: number;
  left?: ClusterNode;
  right?: ClusterNode;
  members: number[];
}

function getClusterVariance(cov: number[][], indices: number[]): number {
  const diagInv = indices.map((idx) => {
    const v = cov[idx][idx];
    return v > 1e-12 ? 1 / v : 1e12;
  });
  const sumInv = diagInv.reduce((a, b) => a + b, 0);
  const ivpWeights = diagInv.map((x) => x / sumInv);

  let variance = 0;
  for (let i = 0; i < indices.length; i++) {
    for (let j = 0; j < indices.length; j++) {
      variance += ivpWeights[i] * ivpWeights[j] * cov[indices[i]][indices[j]];
    }
  }
  return Math.max(1e-12, variance);
}

function buildSingleLinkageOrder(dist: number[][], n: number): number[] {
  if (n <= 1) return n === 1 ? [0] : [];

  const clusters: ClusterNode[] = Array.from({ length: n }, (_, i) => ({
    id: i,
    members: [i],
  }));
  let nextId = n;

  while (clusters.length > 1) {
    let bestI = 0;
    let bestJ = 1;
    let bestDist = Infinity;

    for (let i = 0; i < clusters.length; i++) {
      for (let j = i + 1; j < clusters.length; j++) {
        // Single-linkage distance: min pairwise distance between cluster members
        let dMin = Infinity;
        for (const a of clusters[i].members) {
          for (const b of clusters[j].members) {
            if (dist[a][b] < dMin) dMin = dist[a][b];
          }
        }
        if (dMin < bestDist - 1e-12) {
          bestDist = dMin;
          bestI = i;
          bestJ = j;
        }
      }
    }

    const left = clusters[bestI];
    const right = clusters[bestJ];
    const merged: ClusterNode = {
      id: nextId++,
      left,
      right,
      members: [...left.members, ...right.members],
    };

    clusters.splice(bestJ, 1);
    clusters.splice(bestI, 1, merged);
  }

  // Quasi-diagonalization via deterministic pre-order leaf traversal
  const ordered: number[] = [];
  const traverse = (node: ClusterNode) => {
    if (!node.left && !node.right) {
      ordered.push(node.id);
      return;
    }
    if (node.left) traverse(node.left);
    if (node.right) traverse(node.right);
  };
  traverse(clusters[0]);
  return ordered;
}

function applyMaxWeightCap(weights: number[], maxWeight: number): number[] {
  const n = weights.length;
  const effectiveCap = Math.max(1 / n, Math.min(1, maxWeight));
  const w = [...weights];

  for (let iter = 0; iter < 50; iter++) {
    let excess = 0;
    let uncappedSum = 0;
    for (let i = 0; i < n; i++) {
      if (w[i] > effectiveCap) {
        excess += w[i] - effectiveCap;
        w[i] = effectiveCap;
      } else {
        uncappedSum += w[i];
      }
    }
    if (excess <= 1e-10 || uncappedSum <= 1e-10) break;
    for (let i = 0; i < n; i++) {
      if (w[i] < effectiveCap) {
        w[i] += excess * (w[i] / uncappedSum);
      }
    }
  }

  const total = w.reduce((a, b) => a + b, 0);
  return total > 0 ? w.map((x) => x / total) : w;
}

/**
 * Computes Hierarchical Risk Parity (HRP) portfolio weights without inverting the covariance matrix.
 *
 * @param input - Asset list, N x N covariance matrix, and optional maxWeight cap
 * @returns GCR v1.0 enveloped HRP weights, seriated asset order, volatility, and effective asset count
 * @edgeCases Throws if matrix dimensions do not match assets; handles single-asset and collinear matrices stably.
 */
export function optimizeHierarchicalRiskParity(input: HrpInput): EngineEnvelopeResult<HrpOutput> {
  const { assets, covarianceMatrix, maxWeight = 1.0, calculationTimestamp } = input;
  const n = assets.length;

  if (n === 0 || covarianceMatrix.length !== n || covarianceMatrix.some((r) => r.length !== n)) {
    throw new Error("HRP requires a non-empty square N x N covariance matrix matching assets length");
  }

  return withEngineEnvelopeSync<HrpOutput>(
    {
      engineId: "hrp-optimizer",
      engineName: "Hierarchical Risk Parity (HRP) Optimizer",
      engineVersion: HRP_ENGINE_VERSION,
      category: "Portfolio",
      inputsUsed: { assetsCount: n, maxWeight },
      formulaApplied:
        "HRP (Lopez de Prado 2016): d_ij = sqrt(0.5*(1-rho_ij)) -> Single-Linkage Seriation -> Recursive Inverse-Variance Bisection",
      calculationTimestamp,
      itemsProcessed: n,
      getIntermediateSteps: (d) => ({
        orderedAssets: d.orderedAssets,
        portfolioVolatilityPct: d.portfolioVolatilityPct,
        effectiveAssetCount: d.effectiveAssetCount,
      }),
    },
    () => {
      if (n === 1) {
        const volPct = +(Math.sqrt(Math.max(0, covarianceMatrix[0][0])) * 100).toFixed(2);
        return {
          weights: { [assets[0]]: 1 },
          weightsPct: { [assets[0]]: 100 },
          orderedAssets: [assets[0]],
          portfolioVolatilityPct: volPct,
          effectiveAssetCount: 1,
          maxWeightApplied: 1,
        };
      }

      // 1. Correlation & distance matrix
      const std = assets.map((_, i) => Math.sqrt(Math.max(1e-12, covarianceMatrix[i][i])));
      const dist: number[][] = Array.from({ length: n }, () => new Array(n).fill(0));
      for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
          const rho = Math.max(-1, Math.min(1, covarianceMatrix[i][j] / (std[i] * std[j])));
          const d = Math.sqrt(Math.max(0, 0.5 * (1 - rho)));
          dist[i][j] = d;
          dist[j][i] = d;
        }
      }

      // 2. Single-linkage clustering & quasi-diagonalization
      const order = buildSingleLinkageOrder(dist, n);

      // 3. Recursive inverse-variance bisection
      const rawWeights = new Array<number>(n).fill(1);
      const queue: number[][] = [order];

      while (queue.length > 0) {
        const cluster = queue.shift()!;
        if (cluster.length <= 1) continue;

        const mid = Math.floor(cluster.length / 2);
        const left = cluster.slice(0, mid);
        const right = cluster.slice(mid);

        const varLeft = getClusterVariance(covarianceMatrix, left);
        const varRight = getClusterVariance(covarianceMatrix, right);
        const alpha = 1 - varLeft / (varLeft + varRight);

        for (const idx of left) rawWeights[idx] *= alpha;
        for (const idx of right) rawWeights[idx] *= 1 - alpha;

        if (left.length > 1) queue.push(left);
        if (right.length > 1) queue.push(right);
      }

      // 4. Normalize and apply optional SEBI single-asset weight cap
      const sumW = rawWeights.reduce((a, b) => a + b, 0);
      const normalized = rawWeights.map((x) => x / sumW);
      const capped = maxWeight < 1 ? applyMaxWeightCap(normalized, maxWeight) : normalized;

      // 5. Compute portfolio volatility and effective asset count (1 / HHI)
      let portVar = 0;
      let hhi = 0;
      for (let i = 0; i < n; i++) {
        hhi += capped[i] * capped[i];
        for (let j = 0; j < n; j++) {
          portVar += capped[i] * capped[j] * covarianceMatrix[i][j];
        }
      }

      const weights: Record<string, number> = {};
      const weightsPct: Record<string, number> = {};
      for (let i = 0; i < n; i++) {
        weights[assets[i]] = +capped[i].toFixed(6);
        weightsPct[assets[i]] = +(capped[i] * 100).toFixed(2);
      }

      return {
        weights,
        weightsPct,
        orderedAssets: order.map((idx) => assets[idx]),
        portfolioVolatilityPct: +(Math.sqrt(Math.max(0, portVar)) * 100).toFixed(2),
        effectiveAssetCount: +(1 / Math.max(1e-9, hhi)).toFixed(2),
        maxWeightApplied: Math.max(1 / n, Math.min(1, maxWeight)),
      };
    },
  );
}
