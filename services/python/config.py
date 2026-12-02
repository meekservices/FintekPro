"""
Shared Quantitative & Market Assumptions Config (SSOT)
Aligned with server/config/market-assumptions.ts.
"""

import os

TRADING_DAYS = 252
RF_ANNUAL = float(os.getenv("FINTEK_RF_ANNUAL", "0.0715"))  # India 10Y G-Sec yield (7.15% p.a.)
RF_DAILY = RF_ANNUAL / TRADING_DAYS
RF_MONTHLY = (1.0 + RF_ANNUAL) ** (1.0 / 12.0) - 1.0
