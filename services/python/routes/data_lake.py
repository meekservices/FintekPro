import logging
import httpx
from datetime import datetime, timedelta
from typing import Optional, List
from fastapi import APIRouter, Depends, Query, HTTPException
from pydantic import BaseModel
from auth import verify_token, TokenPayload
import os
import json

logger = logging.getLogger("data_lake")
router = APIRouter(prefix="/api/data-lake", tags=["data-lake"])

class DataLakeFile(BaseModel):
    path: str
    stored_at: str
    file_size_bytes: int

def _get_gcs_client():
    try:
        from google.cloud import storage  # type: ignore
        return storage.Client()
    except Exception:
        return None

async def sign_object_url(bucket_name: str, object_name: str, method: str, ttl_sec: int = 3600):
    client = _get_gcs_client()
    if client is not None:
        try:
            bucket = client.bucket(bucket_name)
            blob = bucket.blob(object_name)
            return blob.generate_signed_url(version="v4", expiration=timedelta(seconds=ttl_sec), method=method)
        except Exception as exc:
            logger.error(f"GCS v4 signed URL failed: {exc}")
            raise HTTPException(status_code=503, detail="Object storage signing unavailable")

    sidecar = os.getenv("REPLIT_SIDECAR_ENDPOINT", "").strip()
    if not sidecar:
        raise HTTPException(
            status_code=503,
            detail="Object storage provider not configured (install google-cloud-storage or configure GCS credentials)",
        )

    request_body = {
        "bucket_name": bucket_name,
        "object_name": object_name,
        "method": method,
        "expires_at": datetime.fromtimestamp(datetime.now().timestamp() + ttl_sec).isoformat() + "Z"
    }
    async with httpx.AsyncClient(timeout=10.0) as http_client:
        response = await http_client.post(
            f"{sidecar}/object-storage/signed-object-url",
            json=request_body
        )
        if response.status_code != 200:
            logger.error(f"Failed to sign object URL: {response.text}")
            raise HTTPException(status_code=502, detail="Failed to sign object URL")
        return response.json().get("signed_url")

def parse_object_path(path: str):
    if path.startswith("/"):
        path = path[1:]
    parts = path.split("/")
    if len(parts) < 2:
        raise HTTPException(status_code=400, detail="Invalid path: must contain at least a bucket name")
    return parts[0], "/".join(parts[1:])

_NSE_HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
    "Referer": "https://www.nseindia.com/",
}

def _get_object_storage_bucket() -> Optional[str]:
    """Return the bucket name from PUBLIC_OBJECT_SEARCH_PATHS, or None if unconfigured."""
    raw = os.getenv("PUBLIC_OBJECT_SEARCH_PATHS", "").split(",")[0].strip()
    if not raw:
        return None
    try:
        parts = raw.lstrip("/").split("/")
        return parts[0] if parts else None
    except Exception:
        return None

@router.post("/store-bhavcopy")
async def store_bhavcopy(_: TokenPayload = Depends(verify_token)):
    now = datetime.now()
    year = now.strftime("%Y")
    month_name = now.strftime("%b").upper()
    month_num = now.strftime("%m")
    day = now.strftime("%d")

    url = f"https://archives.nseindia.com/content/historical/EQUITIES/{year}/{month_name}/cm{day}{month_name}{year}bhav.csv.zip"

    bucket_name = _get_object_storage_bucket()
    if not bucket_name:
        logger.warning("[data-lake] store-bhavcopy skipped: PUBLIC_OBJECT_SEARCH_PATHS not set")
        return {
            "stored": False,
            "skipped": True,
            "reason": "Object storage not configured (PUBLIC_OBJECT_SEARCH_PATHS missing in this service)",
            "url": url,
        }

    object_name = f"data-lake/nse/bhavcopy/{year}/{month_num}/{day}/bhavcopy.csv.zip"

    try:
        async with httpx.AsyncClient(timeout=30.0, follow_redirects=True, headers=_NSE_HEADERS) as client:
            resp = await client.get(url)
            if resp.status_code == 403:
                return {"stored": False, "error": "NSE archives blocked this IP (403)", "url": url}
            if resp.status_code == 404:
                return {"stored": False, "error": f"Bhavcopy not yet available for {day}-{month_name}-{year}", "url": url}
            if resp.status_code != 200:
                return {"stored": False, "error": f"NSE returned {resp.status_code}", "url": url}

            content = resp.content
            upload_url = await sign_object_url(bucket_name, object_name, "PUT")
            upload_resp = await client.put(upload_url, content=content, headers={"Content-Type": "application/zip"})
            if upload_resp.status_code not in (200, 201):
                logger.error(f"[data-lake] Object storage upload failed: {upload_resp.status_code}")
                return {"stored": False, "error": f"Object storage upload failed ({upload_resp.status_code})"}

            return {
                "stored": True,
                "path": f"/{bucket_name}/{object_name}",
                "file_size_bytes": len(content),
                "url_fetched": url,
            }
    except Exception as e:
        logger.error(f"[data-lake] store-bhavcopy error: {e}")
        return {"stored": False, "error": str(e)}

@router.post("/store-amfi-nav")
async def store_amfi_nav(_: TokenPayload = Depends(verify_token)):
    url = "https://www.amfiindia.com/spages/NAVAll.txt"
    now = datetime.now()
    year = now.strftime("%Y")
    month = now.strftime("%m")
    day = now.strftime("%d")

    bucket_name = _get_object_storage_bucket()
    if not bucket_name:
        logger.warning("[data-lake] store-amfi-nav skipped: PUBLIC_OBJECT_SEARCH_PATHS not set")
        return {
            "stored": False,
            "skipped": True,
            "reason": "Object storage not configured (PUBLIC_OBJECT_SEARCH_PATHS missing in this service)",
        }

    object_name = f"data-lake/amfi/nav/{year}/{month}/{day}/NAVAll.txt"

    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await client.get(url)
            if resp.status_code != 200:
                return {"stored": False, "error": f"AMFI returned {resp.status_code}"}

            content = resp.content
            upload_url = await sign_object_url(bucket_name, object_name, "PUT")
            upload_resp = await client.put(upload_url, content=content, headers={"Content-Type": "text/plain"})
            if upload_resp.status_code not in (200, 201):
                return {"stored": False, "error": f"Object storage upload failed ({upload_resp.status_code})"}

            return {
                "stored": True,
                "path": f"/{bucket_name}/{object_name}",
                "file_size_bytes": len(content),
            }
    except Exception as e:
        logger.error(f"[data-lake] store-amfi-nav error: {e}")
        return {"stored": False, "error": str(e)}

@router.get("/list")
async def list_files(
    asset: str = Query(..., pattern="^(nse|amfi)$"),
    from_date: Optional[str] = None,
    to_date: Optional[str] = None,
    _: TokenPayload = Depends(verify_token)
):
    bucket_name = _get_object_storage_bucket()
    client = _get_gcs_client()
    if not bucket_name or client is None:
        return []

    prefix = f"data-lake/{asset}/"
    try:
        blobs = client.list_blobs(bucket_name, prefix=prefix, max_results=200)
        return [
            {
                "path": f"/{bucket_name}/{b.name}",
                "stored_at": b.updated.isoformat() if b.updated else None,
                "file_size_bytes": b.size or 0,
            }
            for b in blobs
        ]
    except Exception as exc:
        logger.warning(f"[data-lake] GCS list_blobs failed: {exc}")
        return []

@router.get("/retrieve")
async def retrieve_file(path: str, _: TokenPayload = Depends(verify_token)):
    bucket_name, object_name = parse_object_path(path)
    url = await sign_object_url(bucket_name, object_name, "GET")
    return {"url": url}
