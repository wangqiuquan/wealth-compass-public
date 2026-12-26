"""Incremental financial statement snapshot builder for curated A/HK companies.

Outputs:
  - ``public/data/financials/index.json``
  - ``public/data/financials/{code}.json`` (matches TS ``FinancialStatementBundle`` schema)

Uses Eastmoney datacenter F10 four-industry tables (G/B/I/S) for A-shares and
vertical PC tables for HK stocks. Incrementally skips refetching statements
when the cached file is < 7 days old and MAINFINADATA's latest REPORT_DATE /
NOTICE_DATE has not changed.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import httpx

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from fuyao_client import (  # noqa: E402
    FuyaoApiError,
    FuyaoClient,
    FuyaoDailyLimitError,
    FuyaoMissingKeyError,
    to_float_or_none,
)

CST_TZ = timezone(timedelta(hours=8))
FUYAO_BATCH_SIZE = 10

REPO_ROOT = SCRIPT_DIR.parent
OUT_DIR = REPO_ROOT / "public" / "data" / "financials"
INDEX_PATH = OUT_DIR / "index.json"
EM_URL = "https://datacenter.eastmoney.com/securities/api/data/v1/get"
REFRESH_DAYS = 7
REQUEST_DELAY_SEC = 0.08

MAIN_COLUMNS = ",".join([
    "SECUCODE", "SECURITY_NAME_ABBR", "ORG_TYPE", "REPORT_DATE", "REPORT_TYPE",
    "REPORT_DATE_NAME", "NOTICE_DATE", "ROEKCJQ", "NONPERLOAN", "BLDKBBL",
    "LOAN_PROVISION_RATIO", "NET_INTEREST_MARGIN", "NET_INTEREST_SPREAD",
    "NEWCAPITALADER", "HXYJBCZL", "FIRST_ADEQUACY_RATIO", "LTDRR",
])

GBALANCE_COLUMNS = ",".join([
    "SECUCODE", "REPORT_DATE", "REPORT_DATE_NAME", "REPORT_TYPE", "NOTICE_DATE", "ORG_TYPE",
    "MONETARYFUNDS", "TRADE_FINASSET_NOTFVTPL", "LEND_FUND",
    "NOTE_ACCOUNTS_RECE", "ACCOUNTS_RECE", "NOTE_RECE", "FINANCE_RECE", "PREPAYMENT",
    "TOTAL_OTHER_RECE", "INVENTORY", "CONTRACT_ASSET", "OTHER_CURRENT_ASSET", "TOTAL_CURRENT_ASSETS",
    "LONG_EQUITY_INVEST", "OTHER_EQUITY_INVEST", "OTHER_NONCURRENT_FINASSET", "INVEST_REALESTATE",
    "FIXED_ASSET", "CIP", "USERIGHT_ASSET", "INTANGIBLE_ASSET", "DEVELOP_EXPENSE", "GOODWILL",
    "LONG_PREPAID_EXPENSE", "DEFER_TAX_ASSET", "OTHER_NONCURRENT_ASSET", "TOTAL_NONCURRENT_ASSETS",
    "TOTAL_ASSETS",
    "SHORT_LOAN", "NOTE_ACCOUNTS_PAYABLE", "ACCOUNTS_PAYABLE", "NOTE_PAYABLE", "CONTRACT_LIAB",
    "ADVANCE_RECEIVABLES", "STAFF_SALARY_PAYABLE", "TAX_PAYABLE", "TOTAL_OTHER_PAYABLE",
    "NONCURRENT_LIAB_1YEAR", "OTHER_CURRENT_LIAB", "TOTAL_CURRENT_LIAB",
    "LONG_LOAN", "BOND_PAYABLE", "LEASE_LIAB", "LONG_PAYABLE", "PREDICT_LIAB", "DEFER_INCOME",
    "DEFER_TAX_LIAB", "TOTAL_NONCURRENT_LIAB", "TOTAL_LIABILITIES",
    "SHARE_CAPITAL", "CAPITAL_RESERVE", "TREASURY_SHARES", "SURPLUS_RESERVE", "UNASSIGN_RPOFIT",
    "TOTAL_PARENT_EQUITY", "MINORITY_EQUITY", "TOTAL_EQUITY",
])

GINCOME_COLUMNS = ",".join([
    "SECUCODE", "REPORT_DATE", "REPORT_DATE_NAME", "REPORT_TYPE", "NOTICE_DATE", "ORG_TYPE",
    "TOTAL_OPERATE_INCOME", "OPERATE_INCOME", "TOTAL_OPERATE_COST", "OPERATE_COST",
    "OPERATE_TAX_ADD", "SALE_EXPENSE", "MANAGE_EXPENSE", "RESEARCH_EXPENSE",
    "FINANCE_EXPENSE", "FE_INTEREST_EXPENSE", "FE_INTEREST_INCOME",
    "OTHER_INCOME", "INVEST_INCOME", "INVEST_JOINT_INCOME", "FAIRVALUE_CHANGE_INCOME",
    "CREDIT_IMPAIRMENT_INCOME", "ASSET_IMPAIRMENT_INCOME", "ASSET_DISPOSAL_INCOME",
    "OPERATE_PROFIT", "NONBUSINESS_INCOME", "NONBUSINESS_EXPENSE", "TOTAL_PROFIT",
    "INCOME_TAX", "NETPROFIT", "PARENT_NETPROFIT", "MINORITY_INTEREST",
    "DEDUCT_PARENT_NETPROFIT", "BASIC_EPS",
])

GCASHFLOW_COLUMNS = ",".join([
    "SECUCODE", "REPORT_DATE", "REPORT_DATE_NAME", "REPORT_TYPE", "NOTICE_DATE", "ORG_TYPE",
    "SALES_SERVICES", "RECEIVE_TAX_REFUND", "RECEIVE_OTHER_OPERATE", "TOTAL_OPERATE_INFLOW",
    "BUY_SERVICES", "PAY_STAFF_CASH", "PAY_ALL_TAX", "PAY_OTHER_OPERATE", "TOTAL_OPERATE_OUTFLOW",
    "NETCASH_OPERATE",
    "WITHDRAW_INVEST", "RECEIVE_INVEST_INCOME", "DISPOSAL_LONG_ASSET", "TOTAL_INVEST_INFLOW",
    "CONSTRUCT_LONG_ASSET", "INVEST_PAY_CASH", "OBTAIN_SUBSIDIARY_OTHER", "TOTAL_INVEST_OUTFLOW",
    "NETCASH_INVEST",
    "ACCEPT_INVEST_CASH", "RECEIVE_LOAN_CASH", "ISSUE_BOND", "TOTAL_FINANCE_INFLOW",
    "PAY_DEBT_CASH", "ASSIGN_DIVIDEND_PORFIT", "PAY_OTHER_FINANCE", "TOTAL_FINANCE_OUTFLOW",
    "NETCASH_FINANCE",
    "RATE_CHANGE_EFFECT", "CCE_ADD", "BEGIN_CCE", "END_CCE",
    "FA_IR_DEPR", "IA_AMORTIZE", "LPE_AMORTIZE",
])

BBALANCE_COLUMNS = ",".join([
    "SECUCODE", "REPORT_DATE", "REPORT_DATE_NAME", "REPORT_TYPE", "NOTICE_DATE", "ORG_TYPE",
    "CASH_DEPOSIT_PBC", "DEPOSIT_INTERBANK", "LEND_FUND", "LOAN_ADVANCE",
    "FVTPL_FINASSET", "AMORTIZE_COST_FINASSET", "FVTOCI_FINASSET",
    "LONG_EQUITY_INVEST", "INVEST_REALESTATE", "FIXED_ASSET", "USERIGHT_ASSET",
    "INTANGIBLE_ASSET", "DEFER_TAX_ASSET",
    "ACCEPT_DEPOSIT", "IOFI_DEPOSIT", "BORROW_FUND", "BOND_PAYABLE", "LEASE_LIAB", "DEFER_TAX_LIAB",
    "OTHER_EQUITY_TOOL", "TOTAL_ASSETS", "TOTAL_LIABILITIES",
    "TOTAL_PARENT_EQUITY", "MINORITY_EQUITY", "TOTAL_EQUITY",
])

BINCOME_COLUMNS = ",".join([
    "SECUCODE", "REPORT_DATE", "REPORT_DATE_NAME", "REPORT_TYPE", "NOTICE_DATE", "ORG_TYPE",
    "OPERATE_INCOME", "INTEREST_INCOME", "INTEREST_EXPENSE", "INTEREST_NI",
    "FEE_COMMISSION_INCOME", "FEE_COMMISSION_EXPENSE", "FEE_COMMISSION_NI",
    "INVEST_INCOME", "FAIRVALUE_CHANGE_INCOME",
    "OPERATE_EXPENSE", "BUSINESS_MANAGE_EXPENSE", "CREDIT_IMPAIRMENT_LOSS",
    "OPERATE_PROFIT", "NONBUSINESS_INCOME", "NONBUSINESS_EXPENSE", "TOTAL_PROFIT",
    "INCOME_TAX", "NETPROFIT", "PARENT_NETPROFIT", "MINORITY_INTEREST",
    "DEDUCT_PARENT_NETPROFIT", "BASIC_EPS",
])

BCASHFLOW_COLUMNS = ",".join([
    "SECUCODE", "REPORT_DATE", "REPORT_DATE_NAME", "REPORT_TYPE", "NOTICE_DATE", "ORG_TYPE",
    "CUSTOMER_DEPOSIT_ADD", "LOAN_ADVANCE_ADD", "PAY_STAFF_CASH",
    "NETCASH_OPERATE",
    "WITHDRAW_INVEST", "RECEIVE_INVEST_INCOME", "DISPOSAL_LONG_ASSET", "TOTAL_INVEST_INFLOW",
    "CONSTRUCT_LONG_ASSET", "INVEST_PAY_CASH", "TOTAL_INVEST_OUTFLOW", "NETCASH_INVEST",
    "ISSUE_BOND", "ASSIGN_DIVIDEND_PORFIT", "NETCASH_FINANCE",
    "CCE_ADD", "BEGIN_CCE", "END_CCE",
])

IBALANCE_COLUMNS = ",".join([
    "SECUCODE", "REPORT_DATE", "REPORT_DATE_NAME", "REPORT_TYPE", "NOTICE_DATE", "ORG_TYPE",
    "LEND_FUND", "ADVANCE_PREMIUM", "LONG_EQUITY_INVEST", "OTHER_EQUITY_INVEST",
    "INVEST_REALESTATE", "ACCEPT_DEPOSIT", "IOFI_DEPOSIT", "LEASE_LIAB",
    "CAPITAL_RESERVE", "SURPLUS_RESERVE", "DEFER_TAX_LIAB",
    "TOTAL_ASSETS", "TOTAL_LIABILITIES", "TOTAL_PARENT_EQUITY", "MINORITY_EQUITY", "TOTAL_EQUITY",
])

IINCOME_COLUMNS = ",".join([
    "SECUCODE", "REPORT_DATE", "REPORT_DATE_NAME", "REPORT_TYPE", "NOTICE_DATE", "ORG_TYPE",
    "OPERATE_INCOME", "EARNED_PREMIUM", "INSURANCE_INCOME",
    "INVEST_INCOME", "INVEST_JOINT_INCOME", "FAIRVALUE_CHANGE",
    "OPERATE_EXPENSE", "OPERATE_TAX_ADD", "BUSINESS_MANAGE_EXPENSE", "INTEREST_EXPENSE",
    "OPERATE_PROFIT", "INCOME_TAX", "NETPROFIT", "PARENT_NETPROFIT", "MINORITY_INTEREST",
    "DEDUCT_PARENT_NETPROFIT", "BASIC_EPS",
])

ICASHFLOW_COLUMNS = ",".join([
    "SECUCODE", "REPORT_DATE", "REPORT_DATE_NAME", "REPORT_TYPE", "NOTICE_DATE", "ORG_TYPE",
    "NETCASH_OPERATE", "CONSTRUCT_LONG_ASSET", "NETCASH_INVEST",
    "ACCEPT_INVEST_CASH", "ASSIGN_DIVIDEND_PORFIT", "NETCASH_FINANCE",
    "CCE_ADD", "BEGIN_CCE", "END_CCE",
])

SBALANCE_COLUMNS = ",".join([
    "SECUCODE", "REPORT_DATE", "REPORT_DATE_NAME", "REPORT_TYPE", "NOTICE_DATE", "ORG_TYPE",
    "SETTLE_EXCESS_RESERVE", "LONG_EQUITY_INVEST", "OTHER_EQUITY_INVEST", "INVEST_REALESTATE",
    "SHORT_LOAN", "BORROW_FUND", "AGENT_TRADE_SECURITY", "LONG_LOAN", "BOND_PAYABLE",
    "LEASE_LIAB", "PREDICT_LIAB", "DEFER_TAX_LIAB", "OTHER_EQUITY_TOOL",
    "TOTAL_ASSETS", "TOTAL_LIABILITIES", "TOTAL_PARENT_EQUITY", "MINORITY_EQUITY", "TOTAL_EQUITY",
])

SINCOME_COLUMNS = ",".join([
    "SECUCODE", "REPORT_DATE", "REPORT_DATE_NAME", "REPORT_TYPE", "NOTICE_DATE", "ORG_TYPE",
    "OPERATE_INCOME", "FEE_COMMISSION_NI", "AGENT_SECURITY_NI", "SECURITY_UNDERWRITE_NI",
    "ASSET_MANAGE_NI", "INTEREST_NI", "INVEST_INCOME", "INVEST_JOINT_INCOME",
    "FAIRVALUE_CHANGE_INCOME", "OPERATE_EXPENSE", "OPERATE_TAX_ADD", "BUSINESS_MANAGE_EXPENSE",
    "OPERATE_PROFIT", "INCOME_TAX", "NETPROFIT", "PARENT_NETPROFIT",
    "DEDUCT_PARENT_NETPROFIT", "BASIC_EPS",
])

SCASHFLOW_COLUMNS = ",".join([
    "SECUCODE", "REPORT_DATE", "REPORT_DATE_NAME", "REPORT_TYPE", "NOTICE_DATE", "ORG_TYPE",
    "NETCASH_OPERATE", "CONSTRUCT_LONG_ASSET", "NETCASH_INVEST",
    "ACCEPT_INVEST_CASH", "ASSIGN_DIVIDEND_PORFIT", "NETCASH_FINANCE",
    "CCE_ADD", "BEGIN_CCE", "END_CCE",
])

PREDICT_COLUMNS = ",".join([
    "SECUCODE", "REPORT_DATE", "NOTICE_DATE", "PREDICT_TYPE",
    "PREDICT_AMT_LOWER", "PREDICT_AMT_UPPER", "ADD_AMP_LOWER", "ADD_AMP_UPPER",
    "PREDICT_CONTENT", "CHANGE_REASON_EXPLAIN", "PREDICT_FINANCE",
])

REPORT_TABLES: dict[str, dict[str, str]] = {
    "general": {
        "balance": "RPT_F10_FINANCE_GBALANCE",
        "income": "RPT_F10_FINANCE_GINCOME",
        "cashflow": "RPT_F10_FINANCE_GCASHFLOW",
        "bcols": GBALANCE_COLUMNS,
        "icols": GINCOME_COLUMNS,
        "ccols": GCASHFLOW_COLUMNS,
    },
    "bank": {
        "balance": "RPT_F10_FINANCE_BBALANCE",
        "income": "RPT_F10_FINANCE_BINCOME",
        "cashflow": "RPT_F10_FINANCE_BCASHFLOW",
        "bcols": BBALANCE_COLUMNS,
        "icols": BINCOME_COLUMNS,
        "ccols": BCASHFLOW_COLUMNS,
    },
    "insurance": {
        "balance": "RPT_F10_FINANCE_IBALANCE",
        "income": "RPT_F10_FINANCE_IINCOME",
        "cashflow": "RPT_F10_FINANCE_ICASHFLOW",
        "bcols": IBALANCE_COLUMNS,
        "icols": IINCOME_COLUMNS,
        "ccols": ICASHFLOW_COLUMNS,
    },
    "securities": {
        "balance": "RPT_F10_FINANCE_SBALANCE",
        "income": "RPT_F10_FINANCE_SINCOME",
        "cashflow": "RPT_F10_FINANCE_SCASHFLOW",
        "bcols": SBALANCE_COLUMNS,
        "icols": SINCOME_COLUMNS,
        "ccols": SCASHFLOW_COLUMNS,
    },
}


def load_company_pool() -> list[dict[str, str]]:
    """Load the full 150 curated companies (142 A-share + 8 HK) from _ashare_core."""
    try:
        from _ashare_core import STOCK_POOL  # type: ignore[import-not-found]
        return [{"code": s["code"], "exch": s["exch"], "name": s["name"]} for s in STOCK_POOL]
    except Exception:
        extra_path = SCRIPT_DIR / "companies.json"
        raw = json.loads(extra_path.read_text(encoding="utf-8"))
        return [{"code": s["code"], "exch": s["exch"], "name": s["name"]} for s in raw]


def _num(v: Any) -> float | None:
    if v is None or v == "":
        return None
    try:
        n = float(v)
    except (TypeError, ValueError):
        return None
    if n != n or n in (float("inf"), float("-inf")):
        return None
    return n


def _yi(v: Any) -> float | None:
    n = _num(v)
    return round(n / 1e8, 4) if n is not None else None


def _rnd(v: Any, digits: int = 4) -> float | None:
    n = _num(v)
    return round(n, digits) if n is not None else None


def _date(v: Any) -> str:
    return v[:10] if isinstance(v, str) else ""


def _opt_date(v: Any) -> str | None:
    d = _date(v)
    return d if d else None


def _str(v: Any) -> str:
    return v.strip() if isinstance(v, str) else ""


def _org_type(raw: Any) -> tuple[str, str]:
    s = _str(raw)
    if "银行" in s:
        return "bank", "银行"
    if "保险" in s:
        return "insurance", "保险"
    if "证券" in s:
        return "securities", "证券"
    return "general", "通用"


def _fetch_rows(
    client: httpx.Client,
    report_name: str,
    columns: str,
    flt: str,
    page_size: int,
    *,
    sort_columns: str | None = "REPORT_DATE",
    sort_types: str | None = "-1",
) -> list[dict[str, Any]]:
    params: dict[str, str] = {
        "reportName": report_name,
        "columns": columns,
        "filter": flt,
        "pageNumber": "1",
        "pageSize": str(page_size),
        "source": "HSF10",
        "client": "PC",
    }
    if sort_columns:
        params["sortColumns"] = sort_columns
        params["sortTypes"] = sort_types or "-1"
    last_err: Exception | None = None
    for attempt in range(3):
        try:
            resp = client.get(EM_URL, params=params)
            resp.raise_for_status()
            payload = resp.json()
            result = payload.get("result")
            if result is None:
                return []
            data = result.get("data")
            return data if isinstance(data, list) else []
        except Exception as exc:  # noqa: BLE001
            last_err = exc
            time.sleep(0.5 * (attempt + 1))
    raise RuntimeError(f"{report_name} failed after retries: {last_err}")


def _map_income(row: dict[str, Any], org: str) -> dict[str, Any]:
    rd = _date(row.get("REPORT_DATE"))
    rt = _str(row.get("REPORT_TYPE"))
    is_annual = rt == "年报" or rd.endswith("-12-31")
    out: dict[str, Any] = {
        "reportDate": rd,
        "periodName": _str(row.get("REPORT_DATE_NAME")) or f"{rd[:4]}{rt or '报'}",
        "reportType": rt,
        "noticeDate": _opt_date(row.get("NOTICE_DATE")),
        "isAnnual": is_annual,
        "totalOperateIncome": _yi(row.get("TOTAL_OPERATE_INCOME") if row.get("TOTAL_OPERATE_INCOME") is not None else row.get("OPERATE_INCOME")),
        "operateIncome": _yi(row.get("OPERATE_INCOME") if row.get("OPERATE_INCOME") is not None else row.get("TOTAL_OPERATE_INCOME")),
        "totalOperateCost": _yi(row.get("TOTAL_OPERATE_COST") if row.get("TOTAL_OPERATE_COST") is not None else row.get("OPERATE_EXPENSE")),
        "operateCost": _yi(row.get("OPERATE_COST")),
        "operateTaxAdd": _yi(row.get("OPERATE_TAX_ADD")),
        "saleExpense": _yi(row.get("SALE_EXPENSE")),
        "manageExpense": _yi(row.get("MANAGE_EXPENSE") if row.get("MANAGE_EXPENSE") is not None else row.get("BUSINESS_MANAGE_EXPENSE")),
        "researchExpense": _yi(row.get("RESEARCH_EXPENSE")),
        "financeExpense": _yi(row.get("FINANCE_EXPENSE")),
        "feInterestExpense": _yi(row.get("FE_INTEREST_EXPENSE")),
        "feInterestIncome": _yi(row.get("FE_INTEREST_INCOME")),
        "otherIncome": _yi(row.get("OTHER_INCOME")),
        "investIncome": _yi(row.get("INVEST_INCOME")),
        "investJointIncome": _yi(row.get("INVEST_JOINT_INCOME")),
        "fairvalueChangeIncome": _yi(row.get("FAIRVALUE_CHANGE_INCOME") if row.get("FAIRVALUE_CHANGE_INCOME") is not None else row.get("FAIRVALUE_CHANGE")),
        "creditImpairmentIncome": _yi(row.get("CREDIT_IMPAIRMENT_INCOME")),
        "assetImpairmentIncome": _yi(row.get("ASSET_IMPAIRMENT_INCOME")),
        "assetDisposalIncome": _yi(row.get("ASSET_DISPOSAL_INCOME")),
        "operateProfit": _yi(row.get("OPERATE_PROFIT")),
        "nonbusinessIncome": _yi(row.get("NONBUSINESS_INCOME")),
        "nonbusinessExpense": _yi(row.get("NONBUSINESS_EXPENSE")),
        "totalProfit": _yi(row.get("TOTAL_PROFIT")),
        "incomeTax": _yi(row.get("INCOME_TAX")),
        "netProfit": _yi(row.get("NETPROFIT")),
        "parentNetProfit": _yi(row.get("PARENT_NETPROFIT")),
        "minorityInterest": _yi(row.get("MINORITY_INTEREST")),
        "deductParentNetProfit": _yi(row.get("DEDUCT_PARENT_NETPROFIT")),
        "basicEps": _rnd(row.get("BASIC_EPS"), 4),
    }
    if org == "bank":
        ii, ie = _yi(row.get("INTEREST_INCOME")), _yi(row.get("INTEREST_EXPENSE"))
        fi, fe = _yi(row.get("FEE_COMMISSION_INCOME")), _yi(row.get("FEE_COMMISSION_EXPENSE"))
        out.update({
            "interestIncome": ii,
            "interestExpense": ie,
            "interestNetIncome": _yi(row.get("INTEREST_NI")) if row.get("INTEREST_NI") is not None else (round(ii - ie, 4) if ii is not None and ie is not None else None),
            "feeCommissionIncome": fi,
            "feeCommissionExpense": fe,
            "feeCommissionNetIncome": _yi(row.get("FEE_COMMISSION_NI")) if row.get("FEE_COMMISSION_NI") is not None else (round(fi - fe, 4) if fi is not None and fe is not None else None),
            "businessManageExpense": _yi(row.get("BUSINESS_MANAGE_EXPENSE")),
            "creditImpairmentLoss": _yi(row.get("CREDIT_IMPAIRMENT_LOSS")),
        })
    elif org == "insurance":
        out.update({
            "earnedPremium": _yi(row.get("EARNED_PREMIUM")),
            "insuranceIncome": _yi(row.get("INSURANCE_INCOME")),
            "interestExpense": _yi(row.get("INTEREST_EXPENSE")),
            "businessManageExpense": _yi(row.get("BUSINESS_MANAGE_EXPENSE")),
        })
    elif org == "securities":
        out.update({
            "feeCommissionNetIncome": _yi(row.get("FEE_COMMISSION_NI")),
            "agentSecurityNi": _yi(row.get("AGENT_SECURITY_NI")),
            "securityUnderwriteNi": _yi(row.get("SECURITY_UNDERWRITE_NI")),
            "assetManageNi": _yi(row.get("ASSET_MANAGE_NI")),
            "interestNetIncome": _yi(row.get("INTEREST_NI")),
            "businessManageExpense": _yi(row.get("BUSINESS_MANAGE_EXPENSE")),
        })
    return out


def _map_balance(row: dict[str, Any], org: str) -> dict[str, Any]:
    rd = _date(row.get("REPORT_DATE"))
    rt = _str(row.get("REPORT_TYPE"))
    is_annual = rt == "年报" or rd.endswith("-12-31")
    out: dict[str, Any] = {
        "reportDate": rd,
        "periodName": _str(row.get("REPORT_DATE_NAME")) or f"{rd[:4]}{rt or '报'}",
        "reportType": rt,
        "noticeDate": _opt_date(row.get("NOTICE_DATE")),
        "isAnnual": is_annual,
        "monetaryFunds": _yi(row.get("MONETARYFUNDS")),
        "tradeFinAsset": _yi(row.get("TRADE_FINASSET_NOTFVTPL")),
        "lendFund": _yi(row.get("LEND_FUND")),
        "noteAccountsRece": _yi(row.get("NOTE_ACCOUNTS_RECE")),
        "accountsRece": _yi(row.get("ACCOUNTS_RECE")),
        "noteRece": _yi(row.get("NOTE_RECE")),
        "financeRece": _yi(row.get("FINANCE_RECE")),
        "prepayment": _yi(row.get("PREPAYMENT")),
        "totalOtherRece": _yi(row.get("TOTAL_OTHER_RECE")),
        "inventory": _yi(row.get("INVENTORY")),
        "contractAsset": _yi(row.get("CONTRACT_ASSET")),
        "otherCurrentAsset": _yi(row.get("OTHER_CURRENT_ASSET")),
        "totalCurrentAssets": _yi(row.get("TOTAL_CURRENT_ASSETS")),
        "longEquityInvest": _yi(row.get("LONG_EQUITY_INVEST")),
        "otherEquityInvest": _yi(row.get("OTHER_EQUITY_INVEST")),
        "otherNoncurrentFinAsset": _yi(row.get("OTHER_NONCURRENT_FINASSET")),
        "investRealestate": _yi(row.get("INVEST_REALESTATE")),
        "fixedAsset": _yi(row.get("FIXED_ASSET")),
        "cip": _yi(row.get("CIP")),
        "useRightAsset": _yi(row.get("USERIGHT_ASSET")),
        "intangibleAsset": _yi(row.get("INTANGIBLE_ASSET")),
        "developExpense": _yi(row.get("DEVELOP_EXPENSE")),
        "goodwill": _yi(row.get("GOODWILL")),
        "longPrepaidExpense": _yi(row.get("LONG_PREPAID_EXPENSE")),
        "deferTaxAsset": _yi(row.get("DEFER_TAX_ASSET")),
        "otherNoncurrentAsset": _yi(row.get("OTHER_NONCURRENT_ASSET")),
        "totalNoncurrentAssets": _yi(row.get("TOTAL_NONCURRENT_ASSETS")),
        "totalAssets": _yi(row.get("TOTAL_ASSETS")),
        "shortLoan": _yi(row.get("SHORT_LOAN")),
        "noteAccountsPayable": _yi(row.get("NOTE_ACCOUNTS_PAYABLE")),
        "accountsPayable": _yi(row.get("ACCOUNTS_PAYABLE")),
        "notePayable": _yi(row.get("NOTE_PAYABLE")),
        "contractLiab": _yi(row.get("CONTRACT_LIAB")),
        "advanceReceivables": _yi(row.get("ADVANCE_RECEIVABLES")),
        "staffSalaryPayable": _yi(row.get("STAFF_SALARY_PAYABLE")),
        "taxPayable": _yi(row.get("TAX_PAYABLE")),
        "totalOtherPayable": _yi(row.get("TOTAL_OTHER_PAYABLE")),
        "noncurrentLiab1Year": _yi(row.get("NONCURRENT_LIAB_1YEAR")),
        "otherCurrentLiab": _yi(row.get("OTHER_CURRENT_LIAB")),
        "totalCurrentLiab": _yi(row.get("TOTAL_CURRENT_LIAB")),
        "longLoan": _yi(row.get("LONG_LOAN")),
        "bondPayable": _yi(row.get("BOND_PAYABLE")),
        "leaseLiab": _yi(row.get("LEASE_LIAB")),
        "longPayable": _yi(row.get("LONG_PAYABLE")),
        "predictLiab": _yi(row.get("PREDICT_LIAB")),
        "deferIncome": _yi(row.get("DEFER_INCOME")),
        "deferTaxLiab": _yi(row.get("DEFER_TAX_LIAB")),
        "totalNoncurrentLiab": _yi(row.get("TOTAL_NONCURRENT_LIAB")),
        "totalLiabilities": _yi(row.get("TOTAL_LIABILITIES")),
        "shareCapital": _yi(row.get("SHARE_CAPITAL")),
        "capitalReserve": _yi(row.get("CAPITAL_RESERVE")),
        "treasuryShares": _yi(row.get("TREASURY_SHARES")),
        "surplusReserve": _yi(row.get("SURPLUS_RESERVE")),
        "unassignProfit": _yi(row.get("UNASSIGN_RPOFIT")),
        "totalParentEquity": _yi(row.get("TOTAL_PARENT_EQUITY")),
        "minorityEquity": _yi(row.get("MINORITY_EQUITY")),
        "totalEquity": _yi(row.get("TOTAL_EQUITY")),
    }
    if org == "bank":
        out.update({
            "cashDepositPbc": _yi(row.get("CASH_DEPOSIT_PBC")),
            "depositInterbank": _yi(row.get("DEPOSIT_INTERBANK")),
            "loanAdvance": _yi(row.get("LOAN_ADVANCE")),
            "fvtplFinAsset": _yi(row.get("FVTPL_FINASSET")),
            "amortizeCostFinAsset": _yi(row.get("AMORTIZE_COST_FINASSET")),
            "fvtociFinAsset": _yi(row.get("FVTOCI_FINASSET")),
            "acceptDeposit": _yi(row.get("ACCEPT_DEPOSIT")),
            "iofiDeposit": _yi(row.get("IOFI_DEPOSIT")),
            "borrowFund": _yi(row.get("BORROW_FUND")),
            "otherEquityTool": _yi(row.get("OTHER_EQUITY_TOOL")),
        })
    elif org == "insurance":
        out.update({
            "advancePremium": _yi(row.get("ADVANCE_PREMIUM")),
            "acceptDeposit": _yi(row.get("ACCEPT_DEPOSIT")),
            "iofiDeposit": _yi(row.get("IOFI_DEPOSIT")),
        })
    elif org == "securities":
        out.update({
            "agentTradeSecurity": _yi(row.get("AGENT_TRADE_SECURITY")),
            "borrowFund": _yi(row.get("BORROW_FUND")),
            "otherEquityTool": _yi(row.get("OTHER_EQUITY_TOOL")),
            "monetaryFunds": _yi(row.get("SETTLE_EXCESS_RESERVE")),
        })
    return out


def _map_cashflow(row: dict[str, Any], org: str) -> dict[str, Any]:
    rd = _date(row.get("REPORT_DATE"))
    rt = _str(row.get("REPORT_TYPE"))
    is_annual = rt == "年报" or rd.endswith("-12-31")
    out: dict[str, Any] = {
        "reportDate": rd,
        "periodName": _str(row.get("REPORT_DATE_NAME")) or f"{rd[:4]}{rt or '报'}",
        "reportType": rt,
        "noticeDate": _opt_date(row.get("NOTICE_DATE")),
        "isAnnual": is_annual,
        "salesServices": _yi(row.get("SALES_SERVICES")),
        "receiveTaxRefund": _yi(row.get("RECEIVE_TAX_REFUND")),
        "receiveOtherOperate": _yi(row.get("RECEIVE_OTHER_OPERATE")),
        "totalOperateInflow": _yi(row.get("TOTAL_OPERATE_INFLOW")),
        "buyServices": _yi(row.get("BUY_SERVICES")),
        "payStaffCash": _yi(row.get("PAY_STAFF_CASH")),
        "payAllTax": _yi(row.get("PAY_ALL_TAX")),
        "payOtherOperate": _yi(row.get("PAY_OTHER_OPERATE")),
        "totalOperateOutflow": _yi(row.get("TOTAL_OPERATE_OUTFLOW")),
        "netCashOperate": _yi(row.get("NETCASH_OPERATE")),
        "withdrawInvest": _yi(row.get("WITHDRAW_INVEST")),
        "receiveInvestIncome": _yi(row.get("RECEIVE_INVEST_INCOME")),
        "disposalLongAsset": _yi(row.get("DISPOSAL_LONG_ASSET")),
        "totalInvestInflow": _yi(row.get("TOTAL_INVEST_INFLOW")),
        "constructLongAsset": _yi(row.get("CONSTRUCT_LONG_ASSET")),
        "investPayCash": _yi(row.get("INVEST_PAY_CASH")),
        "obtainSubsidiaryOther": _yi(row.get("OBTAIN_SUBSIDIARY_OTHER")),
        "totalInvestOutflow": _yi(row.get("TOTAL_INVEST_OUTFLOW")),
        "netCashInvest": _yi(row.get("NETCASH_INVEST")),
        "acceptInvestCash": _yi(row.get("ACCEPT_INVEST_CASH")),
        "receiveLoanCash": _yi(row.get("RECEIVE_LOAN_CASH")),
        "issueBond": _yi(row.get("ISSUE_BOND")),
        "totalFinanceInflow": _yi(row.get("TOTAL_FINANCE_INFLOW")),
        "payDebtCash": _yi(row.get("PAY_DEBT_CASH")),
        "assignDividendProfit": _yi(row.get("ASSIGN_DIVIDEND_PORFIT")),
        "payOtherFinance": _yi(row.get("PAY_OTHER_FINANCE")),
        "totalFinanceOutflow": _yi(row.get("TOTAL_FINANCE_OUTFLOW")),
        "netCashFinance": _yi(row.get("NETCASH_FINANCE")),
        "rateChangeEffect": _yi(row.get("RATE_CHANGE_EFFECT")),
        "cceAdd": _yi(row.get("CCE_ADD")),
        "beginCce": _yi(row.get("BEGIN_CCE")),
        "endCce": _yi(row.get("END_CCE")),
        "faIrDepr": _yi(row.get("FA_IR_DEPR")),
        "iaAmortize": _yi(row.get("IA_AMORTIZE")),
        "lpeAmortize": _yi(row.get("LPE_AMORTIZE")),
    }
    if org == "bank":
        out.update({
            "customerDepositAdd": _yi(row.get("CUSTOMER_DEPOSIT_ADD")),
            "loanAdvanceAdd": _yi(row.get("LOAN_ADVANCE_ADD")),
        })
    return out


def _map_bank_metrics(row: dict[str, Any]) -> dict[str, Any]:
    rd = _date(row.get("REPORT_DATE"))
    rt = _str(row.get("REPORT_TYPE"))
    return {
        "reportDate": rd,
        "periodName": _str(row.get("REPORT_DATE_NAME")) or f"{rd[:4]}{rt or '报'}",
        "roeDeductWeightedPct": _rnd(row.get("ROEKCJQ"), 2),
        "nonPerLoanPct": _rnd(row.get("NONPERLOAN"), 2),
        "provisionCoveragePct": _rnd(row.get("BLDKBBL"), 2),
        "loanProvisionRatioPct": _rnd(row.get("LOAN_PROVISION_RATIO"), 2),
        "netInterestMarginPct": _rnd(row.get("NET_INTEREST_MARGIN"), 2),
        "netInterestSpreadPct": _rnd(row.get("NET_INTEREST_SPREAD"), 2),
        "capitalAdequacyPct": _rnd(row.get("NEWCAPITALADER"), 2),
        "coreTier1AdequacyPct": _rnd(row.get("HXYJBCZL"), 2),
        "tier1AdequacyPct": _rnd(row.get("FIRST_ADEQUACY_RATIO"), 2),
        # LTDRR is already a decimal ratio (e.g. 0.7265 = 72.65%). NEVER divide by 100!
        "loanToDepositRatio": _rnd(row.get("LTDRR"), 4),
    }


def _dedupe_desc(rows: list[dict[str, Any]], limit: int) -> list[dict[str, Any]]:
    seen: set[str] = set()
    out: list[dict[str, Any]] = []
    for r in sorted(rows, key=lambda x: x.get("reportDate", ""), reverse=True):
        rd = r.get("reportDate", "")
        if not rd or rd in seen:
            continue
        seen.add(rd)
        out.append(r)
        if len(out) >= limit:
            break
    return out


def _pivot_hk(rows: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    out: dict[str, dict[str, Any]] = {}
    for row in rows:
        rd = _date(row.get("REPORT_DATE"))
        name = _str(row.get("STD_ITEM_NAME"))
        if not rd or not name:
            continue
        bucket = out.setdefault(rd, {"date_type": _str(row.get("DATE_TYPE_CODE")), "items": {}})
        bucket["items"][name] = _num(row.get("AMOUNT"))
    return out


def _hk_yi(items: dict[str, float | None], *keys: str) -> float | None:
    for k in keys:
        v = items.get(k)
        if v is not None:
            return round(v / 1e8, 4)
    return None


def _hk_sum_yi(items: dict[str, float | None], *keys: str) -> float | None:
    vals = [items[k] for k in keys if items.get(k) is not None]
    return round(sum(vals) / 1e8, 4) if vals else None  # type: ignore[arg-type]


def _hk_period(rd: str, is_annual: bool) -> str:
    y, mm = rd[:4], rd[5:7]
    if is_annual or mm == "12":
        return f"{y}年报"
    if mm == "06":
        return f"{y}中报"
    if mm == "03":
        return f"{y}一季报"
    if mm == "09":
        return f"{y}三季报"
    return f"{rd}报"


def fetch_hk_bundle(client: httpx.Client, code: str, fallback_name: str, now_iso: str) -> dict[str, Any]:
    secucode = f"{code}.HK"
    flt = f'(SECUCODE="{secucode}")'
    cols = "REPORT_DATE,DATE_TYPE_CODE,STD_ITEM_NAME,AMOUNT"
    inc_p = _pivot_hk(_fetch_rows(client, "RPT_HKF10_FN_INCOME_PC", cols, flt, 500))
    bal_p = _pivot_hk(_fetch_rows(client, "RPT_HKF10_FN_BALANCE_PC", cols, flt, 600))
    cf_p = _pivot_hk(_fetch_rows(client, "RPT_HKF10_FN_CASHFLOW_PC", cols, flt, 600))

    incomes = []
    for rd, b in inc_p.items():
        it = b["items"]
        is_ann = b["date_type"] == "001" or rd.endswith("-12-31")
        rev = _hk_yi(it, "营业额", "营运收入")
        gp = _hk_yi(it, "毛利")
        cost = round(rev - gp, 4) if rev is not None and gp is not None else _hk_yi(it, "营运支出")
        incomes.append({
            "reportDate": rd,
            "periodName": _hk_period(rd, is_ann),
            "reportType": "年报" if is_ann else _hk_period(rd, False)[4:],
            "noticeDate": None,
            "isAnnual": is_ann,
            "totalOperateIncome": rev,
            "operateIncome": rev,
            "totalOperateCost": None,
            "operateCost": cost,
            "operateTaxAdd": None,
            "saleExpense": _hk_yi(it, "销售及分销费用"),
            "manageExpense": _hk_yi(it, "行政开支"),
            "researchExpense": None,
            "financeExpense": _hk_yi(it, "融资成本"),
            "feInterestExpense": _hk_yi(it, "融资成本"),
            "feInterestIncome": _hk_yi(it, "利息收入"),
            "otherIncome": _hk_yi(it, "其他营业收入", "其他收益"),
            "investIncome": None,
            "investJointIncome": _hk_yi(it, "应占联营公司溢利"),
            "fairvalueChangeIncome": None,
            "creditImpairmentIncome": None,
            "assetImpairmentIncome": None,
            "assetDisposalIncome": None,
            "operateProfit": _hk_yi(it, "经营溢利"),
            "nonbusinessIncome": None,
            "nonbusinessExpense": None,
            "totalProfit": _hk_yi(it, "除税前溢利"),
            "incomeTax": _hk_yi(it, "税项"),
            "netProfit": _hk_yi(it, "除税后溢利", "持续经营业务税后利润"),
            "parentNetProfit": _hk_yi(it, "股东应占溢利"),
            "minorityInterest": _hk_yi(it, "少数股东损益"),
            "deductParentNetProfit": None,
            "basicEps": _rnd(it.get("每股基本盈利"), 4),
        })

    balances = []
    for rd, b in bal_p.items():
        it = b["items"]
        is_ann = b["date_type"] == "001" or rd.endswith("-12-31")
        balances.append({
            "reportDate": rd,
            "periodName": _hk_period(rd, is_ann),
            "reportType": "年报" if is_ann else _hk_period(rd, False)[4:],
            "noticeDate": None,
            "isAnnual": is_ann,
            "monetaryFunds": _hk_yi(it, "现金及等价物"),
            "tradeFinAsset": _hk_sum_yi(it, "短期存款", "指定以公允价值记账之金融资产(流动)"),
            "lendFund": None,
            "noteAccountsRece": _hk_yi(it, "应收帐款"),
            "accountsRece": _hk_yi(it, "应收帐款"),
            "noteRece": None,
            "financeRece": None,
            "prepayment": _hk_yi(it, "预付款按金及其他应收款", "预付款项"),
            "totalOtherRece": None,
            "inventory": _hk_yi(it, "存货"),
            "contractAsset": None,
            "otherCurrentAsset": _hk_yi(it, "短期存款"),
            "totalCurrentAssets": _hk_yi(it, "流动资产合计"),
            "longEquityInvest": _hk_sum_yi(it, "联营公司权益", "合营公司权益"),
            "otherEquityInvest": _hk_yi(it, "其他金融资产(非流动)"),
            "otherNoncurrentFinAsset": _hk_yi(it, "指定以公允价值记账之金融资产"),
            "investRealestate": _hk_yi(it, "投资物业"),
            "fixedAsset": _hk_yi(it, "物业厂房及设备"),
            "cip": _hk_yi(it, "在建工程"),
            "useRightAsset": _hk_yi(it, "土地使用权"),
            "intangibleAsset": _hk_yi(it, "无形资产"),
            "developExpense": None,
            "goodwill": _hk_yi(it, "商誉"),
            "longPrepaidExpense": None,
            "deferTaxAsset": _hk_yi(it, "递延税项资产"),
            "otherNoncurrentAsset": None,
            "totalNoncurrentAssets": _hk_yi(it, "非流动资产合计"),
            "totalAssets": _hk_yi(it, "总资产"),
            "shortLoan": _hk_yi(it, "短期贷款"),
            "noteAccountsPayable": _hk_sum_yi(it, "应付帐款", "应付票据"),
            "accountsPayable": _hk_yi(it, "应付帐款"),
            "notePayable": _hk_yi(it, "应付票据"),
            "contractLiab": _hk_yi(it, "递延收入(流动)"),
            "advanceReceivables": None,
            "staffSalaryPayable": None,
            "taxPayable": _hk_yi(it, "应付税项"),
            "totalOtherPayable": _hk_yi(it, "其他应付款及应计费用"),
            "noncurrentLiab1Year": _hk_yi(it, "融资租赁负债(流动)"),
            "otherCurrentLiab": None,
            "totalCurrentLiab": _hk_yi(it, "流动负债合计"),
            "longLoan": _hk_yi(it, "长期贷款"),
            "bondPayable": _hk_yi(it, "应付票据(非流动)"),
            "leaseLiab": _hk_yi(it, "融资租赁负债(非流动)"),
            "longPayable": _hk_yi(it, "长期应付款"),
            "predictLiab": None,
            "deferIncome": _hk_yi(it, "递延收入(非流动)"),
            "deferTaxLiab": _hk_yi(it, "递延税项负债"),
            "totalNoncurrentLiab": _hk_yi(it, "非流动负债合计"),
            "totalLiabilities": _hk_yi(it, "总负债"),
            "shareCapital": _hk_yi(it, "股本"),
            "capitalReserve": _hk_yi(it, "股本溢价"),
            "treasuryShares": _hk_yi(it, "库存股"),
            "surplusReserve": None,
            "unassignProfit": _hk_yi(it, "保留溢利(累计亏损)"),
            "totalParentEquity": _hk_yi(it, "股东权益", "净资产"),
            "minorityEquity": _hk_yi(it, "少数股东权益"),
            "totalEquity": _hk_yi(it, "总权益"),
        })

    cashflows = []
    for rd, b in cf_p.items():
        it = b["items"]
        is_ann = b["date_type"] == "001" or rd.endswith("-12-31")
        capex = _hk_yi(it, "购建无形资产及其他资产", "购建固定资产")
        div_paid = _hk_yi(it, "已付股息(融资)")
        cashflows.append({
            "reportDate": rd,
            "periodName": _hk_period(rd, is_ann),
            "reportType": "年报" if is_ann else _hk_period(rd, False)[4:],
            "noticeDate": None,
            "isAnnual": is_ann,
            "salesServices": None,
            "receiveTaxRefund": None,
            "receiveOtherOperate": None,
            "totalOperateInflow": None,
            "buyServices": None,
            "payStaffCash": None,
            "payAllTax": _hk_yi(it, "已付税项"),
            "payOtherOperate": None,
            "totalOperateOutflow": None,
            "netCashOperate": _hk_yi(it, "经营业务现金净额"),
            "withdrawInvest": _hk_yi(it, "收回投资所得现金"),
            "receiveInvestIncome": _hk_yi(it, "已收股息(投资)"),
            "disposalLongAsset": _hk_yi(it, "处置固定资产"),
            "totalInvestInflow": None,
            "constructLongAsset": abs(capex) if capex is not None else None,
            "investPayCash": _hk_yi(it, "投资支付现金"),
            "obtainSubsidiaryOther": _hk_yi(it, "收购附属公司"),
            "totalInvestOutflow": None,
            "netCashInvest": _hk_yi(it, "投资业务现金净额"),
            "acceptInvestCash": _hk_yi(it, "发行股份"),
            "receiveLoanCash": _hk_yi(it, "新增借款"),
            "issueBond": _hk_yi(it, "发行债券"),
            "totalFinanceInflow": None,
            "payDebtCash": _hk_yi(it, "偿还借款"),
            "assignDividendProfit": abs(div_paid) if div_paid is not None else None,
            "payOtherFinance": None,
            "totalFinanceOutflow": None,
            "netCashFinance": _hk_yi(it, "融资业务现金净额"),
            "rateChangeEffect": _hk_yi(it, "期间变动其他项目"),
            "cceAdd": _hk_yi(it, "现金净额"),
            "beginCce": _hk_yi(it, "期初现金"),
            "endCce": _hk_yi(it, "期末现金"),
            "faIrDepr": _hk_yi(it, "加:折旧及摊销"),
            "iaAmortize": None,
            "lpeAmortize": None,
        })

    recent_inc = _dedupe_desc(incomes, 4)
    ann_inc = _dedupe_desc([x for x in incomes if x["isAnnual"]], 5)
    recent_bal = _dedupe_desc(balances, 4)
    ann_bal = _dedupe_desc([x for x in balances if x["isAnnual"]], 5)
    recent_cf = _dedupe_desc(cashflows, 4)
    ann_cf = _dedupe_desc([x for x in cashflows if x["isAnnual"]], 5)
    return {
        "code": code,
        "secucode": secucode,
        "exch": "HK",
        "name": fallback_name,
        "currency": "HKD",
        "orgType": "general",
        "orgTypeLabel": "通用",
        "source": "snapshot",
        "fetchedAt": now_iso,
        "latestReportDate": recent_inc[0]["reportDate"] if recent_inc else "",
        "latestNoticeDate": None,
        "recentIncome": recent_inc,
        "recentBalance": recent_bal,
        "recentCashflow": recent_cf,
        "annualIncome": ann_inc,
        "annualBalance": ann_bal,
        "annualCashflow": ann_cf,
        "bankMetrics": [],
        "previews": [],
        "warnings": ["港股采用竖表核心映射：研发费用、扣非净利与收现明细在公开竖表中可能缺失，已保留为空值。"],
    }


def fetch_ashare_bundle(
    client: httpx.Client,
    code: str,
    exch: str,
    fallback_name: str,
    main_rows: list[dict[str, Any]],
    now_iso: str,
) -> dict[str, Any]:
    secucode = f"{code}.{exch}"
    latest = main_rows[0]
    org_key, org_label = _org_type(latest.get("ORG_TYPE"))
    spec = REPORT_TABLES[org_key]
    flt = f'(SECUCODE="{secucode}")'
    ann_flt = f'(SECUCODE="{secucode}")(REPORT_TYPE="年报")'

    r_inc = _fetch_rows(client, spec["income"], spec["icols"], flt, 4)
    a_inc = _fetch_rows(client, spec["income"], spec["icols"], ann_flt, 5)
    r_bal = _fetch_rows(client, spec["balance"], spec["bcols"], flt, 4)
    a_bal = _fetch_rows(client, spec["balance"], spec["bcols"], ann_flt, 5)
    r_cf = _fetch_rows(client, spec["cashflow"], spec["ccols"], flt, 4)
    a_cf = _fetch_rows(client, spec["cashflow"], spec["ccols"], ann_flt, 5)

    warnings: list[str] = []
    previews: list[dict[str, Any]] = []
    try:
        p_rows = _fetch_rows(
            client,
            "RPT_PUBLIC_OP_NEWPREDICT",
            PREDICT_COLUMNS,
            f'(SECURITY_CODE="{code}")',
            2,
            sort_columns="REPORT_DATE,NOTICE_DATE",
            sort_types="-1,-1",
        )
        for pr in p_rows:
            previews.append({
                "reportDate": _date(pr.get("REPORT_DATE")),
                "noticeDate": _opt_date(pr.get("NOTICE_DATE")),
                "predictType": _str(pr.get("PREDICT_TYPE")),
                "predictContent": _str(pr.get("PREDICT_CONTENT")),
                "changeReason": _str(pr.get("CHANGE_REASON_EXPLAIN")),
                "profitLowerYi": _yi(pr.get("PREDICT_AMT_LOWER")),
                "profitUpperYi": _yi(pr.get("PREDICT_AMT_UPPER")),
                "chgLowerPct": _rnd(pr.get("ADD_AMP_LOWER"), 2),
                "chgUpperPct": _rnd(pr.get("ADD_AMP_UPPER"), 2),
            })
    except Exception:
        warnings.append("业绩预告暂未拉取成功，不影响三表核心讲读。")

    recent_inc = _dedupe_desc([_map_income(r, org_key) for r in r_inc], 4)
    ann_inc = _dedupe_desc([_map_income(r, org_key) for r in a_inc], 5)
    recent_bal = _dedupe_desc([_map_balance(r, org_key) for r in r_bal], 4)
    ann_bal = _dedupe_desc([_map_balance(r, org_key) for r in a_bal], 5)
    recent_cf = _dedupe_desc([_map_cashflow(r, org_key) for r in r_cf], 4)
    ann_cf = _dedupe_desc([_map_cashflow(r, org_key) for r in a_cf], 5)
    bank_metrics = _dedupe_desc([_map_bank_metrics(r) for r in main_rows], 8) if org_key == "bank" else []

    return {
        "code": code,
        "secucode": secucode,
        "exch": exch,
        "name": _str(latest.get("SECURITY_NAME_ABBR")) or fallback_name,
        "currency": "CNY",
        "orgType": org_key,
        "orgTypeLabel": org_label,
        "source": "snapshot",
        "fetchedAt": now_iso,
        "latestReportDate": _date(latest.get("REPORT_DATE")) or (recent_inc[0]["reportDate"] if recent_inc else ""),
        "latestNoticeDate": _opt_date(latest.get("NOTICE_DATE")),
        "recentIncome": recent_inc,
        "recentBalance": recent_bal,
        "recentCashflow": recent_cf,
        "annualIncome": ann_inc,
        "annualBalance": ann_bal,
        "annualCashflow": ann_cf,
        "bankMetrics": bank_metrics,
        "previews": [p for p in previews if p["predictType"] or p["predictContent"]],
        "warnings": warnings,
    }


def _write_json_atomic(path: Path, payload: dict[str, Any]) -> None:
    tmp = path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    tmp.replace(path)


def _chunks(items: list[Any], size: int = FUYAO_BATCH_SIZE) -> list[list[Any]]:
    return [items[i : i + size] for i in range(0, len(items), size)]


def _ms_to_cst_date(ms: Any) -> str:
    n = to_float_or_none(ms)
    if n is None:
        return ""
    try:
        return datetime.fromtimestamp(n / 1000.0, tz=CST_TZ).strftime("%Y-%m-%d")
    except (OSError, OverflowError, ValueError):
        return ""


def _fuyao_yi(v: Any) -> float | None:
    n = to_float_or_none(v)
    return round(n / 1e8, 4) if n is not None else None


def _fuyao_abs_yi(v: Any) -> float | None:
    n = to_float_or_none(v)
    return round(abs(n) / 1e8, 4) if n is not None else None


def _fuyao_period_name(rd: str, fiscal_period: Any, period_kind: str) -> str:
    year = rd[:4] if len(rd) >= 4 else ""
    fp = _str(fiscal_period).upper()
    if period_kind == "annual" or fp in {"FY", "Q4"}:
        return f"{year}年报" if year else "年报"
    if fp == "Q1" or rd.endswith("-03-31"):
        return f"{year}一季报" if year else "一季报"
    if fp == "Q2" or rd.endswith("-06-30"):
        return f"{year}中报" if year else "中报"
    if fp == "Q3" or rd.endswith("-09-30"):
        return f"{year}三季报" if year else "三季报"
    if rd.endswith("-12-31"):
        return f"{year}年报" if year else "年报"
    return f"{year}财报" if year else "财报"


def _fuyao_report_type(fiscal_period: Any, period_kind: str, rd: str) -> str:
    fp = _str(fiscal_period).upper()
    if period_kind == "annual" or fp in {"FY", "Q4"} or rd.endswith("-12-31"):
        return "年报"
    if fp == "Q1" or rd.endswith("-03-31"):
        return "一季报"
    if fp == "Q2" or rd.endswith("-06-30"):
        return "中报"
    if fp == "Q3" or rd.endswith("-09-30"):
        return "三季报"
    return ""


def _extract_batch_groups(payload: Any) -> dict[str, list[dict[str, Any]]]:
    groups: dict[str, list[dict[str, Any]]] = {}
    if not isinstance(payload, dict):
        return groups
    entries = payload.get("item")
    if not isinstance(entries, list):
        return groups
    for entry in entries:
        if not isinstance(entry, dict):
            continue
        thscode = _str(entry.get("thscode")).upper()
        rows = entry.get("item")
        if thscode:
            groups[thscode] = [r for r in rows if isinstance(r, dict)] if isinstance(rows, list) else []
    return groups


def _map_fuyao_income(row: dict[str, Any], period_kind: str) -> dict[str, Any]:
    rd = _ms_to_cst_date(row.get("period_end_ms"))
    fp = row.get("fiscal_period")
    rt = _fuyao_report_type(fp, period_kind, rd)
    is_annual = rt == "年报" or period_kind == "annual" or rd.endswith("-12-31")
    op_inc = _fuyao_yi(row.get("operating_income"))
    eps_raw = to_float_or_none(row.get("basic_eps"))
    return {
        "reportDate": rd,
        "periodName": _fuyao_period_name(rd, fp, period_kind),
        "reportType": rt,
        "noticeDate": _ms_to_cst_date(row.get("report_date_ms")) or None,
        "isAnnual": is_annual,
        "totalOperateIncome": op_inc,
        "operateIncome": op_inc,
        "totalOperateCost": _fuyao_yi(row.get("operating_expenses")),
        "operateCost": _fuyao_yi(row.get("operating_costs")),
        "operateTaxAdd": None,
        "saleExpense": _fuyao_yi(row.get("sales_fee")),
        "manageExpense": _fuyao_yi(row.get("manage_fee")),
        "researchExpense": _fuyao_yi(row.get("research_and_development_expenses")),
        "financeExpense": None,
        "feInterestExpense": _fuyao_yi(row.get("interest_expenses")),
        "feInterestIncome": None,
        "otherIncome": None,
        "investIncome": None,
        "investJointIncome": None,
        "fairvalueChangeIncome": None,
        "creditImpairmentIncome": None,
        "assetImpairmentIncome": None,
        "assetDisposalIncome": None,
        "operateProfit": _fuyao_yi(row.get("operating_profit")),
        "nonbusinessIncome": None,
        "nonbusinessExpense": None,
        "totalProfit": _fuyao_yi(row.get("profit_total")),
        "incomeTax": _fuyao_yi(row.get("income_tax_expense")),
        "netProfit": _fuyao_yi(row.get("net_profit")),
        "parentNetProfit": _fuyao_yi(row.get("parent_holder_net_profit")),
        "minorityInterest": None,
        "deductParentNetProfit": None,
        # basic_eps is 元/股 — never divide by 1e8.
        "basicEps": round(eps_raw, 4) if eps_raw is not None else None,
    }


def _map_fuyao_balance(row: dict[str, Any], period_kind: str) -> dict[str, Any]:
    rd = _ms_to_cst_date(row.get("period_end_ms"))
    fp = row.get("fiscal_period")
    rt = _fuyao_report_type(fp, period_kind, rd)
    is_annual = rt == "年报" or period_kind == "annual" or rd.endswith("-12-31")
    return {
        "reportDate": rd,
        "periodName": _fuyao_period_name(rd, fp, period_kind),
        "reportType": rt,
        "noticeDate": _ms_to_cst_date(row.get("report_date_ms")) or None,
        "isAnnual": is_annual,
        "monetaryFunds": _fuyao_yi(row.get("cash")),
        "tradeFinAsset": None,
        "lendFund": None,
        "noteAccountsRece": None,
        "accountsRece": _fuyao_yi(row.get("accounts_receivable")),
        "noteRece": None,
        "financeRece": None,
        "prepayment": None,
        "totalOtherRece": None,
        "inventory": None,
        "contractAsset": None,
        "otherCurrentAsset": None,
        "totalCurrentAssets": _fuyao_yi(row.get("total_current_assets")),
        "longEquityInvest": None,
        "otherEquityInvest": None,
        "otherNoncurrentFinAsset": None,
        "investRealestate": None,
        "fixedAsset": None,
        "cip": None,
        "useRightAsset": None,
        "intangibleAsset": None,
        "developExpense": None,
        "goodwill": None,
        "longPrepaidExpense": None,
        "deferTaxAsset": None,
        "otherNoncurrentAsset": None,
        "totalNoncurrentAssets": _fuyao_yi(row.get("non_current_nets_total")),
        "totalAssets": _fuyao_yi(row.get("assets_total")),
        "shortLoan": None,
        "noteAccountsPayable": None,
        "accountsPayable": None,
        "notePayable": None,
        "contractLiab": None,
        "advanceReceivables": None,
        "staffSalaryPayable": None,
        "taxPayable": None,
        "totalOtherPayable": None,
        "noncurrentLiab1Year": None,
        "otherCurrentLiab": None,
        "totalCurrentLiab": None,
        "longLoan": None,
        "bondPayable": None,
        "leaseLiab": None,
        "longPayable": None,
        "predictLiab": None,
        "deferIncome": None,
        "deferTaxLiab": None,
        "totalNoncurrentLiab": None,
        "totalLiabilities": None,
        "shareCapital": None,
        "capitalReserve": None,
        "treasuryShares": None,
        "surplusReserve": None,
        "unassignProfit": None,
        "totalParentEquity": None,
        "minorityEquity": None,
        "totalEquity": _fuyao_yi(row.get("holder_equity_total")),
    }


def _map_fuyao_cashflow(row: dict[str, Any], period_kind: str) -> dict[str, Any]:
    rd = _ms_to_cst_date(row.get("period_end_ms"))
    fp = row.get("fiscal_period")
    rt = _fuyao_report_type(fp, period_kind, rd)
    is_annual = rt == "年报" or period_kind == "annual" or rd.endswith("-12-31")
    return {
        "reportDate": rd,
        "periodName": _fuyao_period_name(rd, fp, period_kind),
        "reportType": rt,
        "noticeDate": _ms_to_cst_date(row.get("report_date_ms")) or None,
        "isAnnual": is_annual,
        "salesServices": None,
        "receiveTaxRefund": None,
        "receiveOtherOperate": None,
        "totalOperateInflow": None,
        "buyServices": None,
        "payStaffCash": None,
        "payAllTax": None,
        "payOtherOperate": None,
        "totalOperateOutflow": None,
        "netCashOperate": _fuyao_yi(row.get("act_cash_flow_net")),
        "withdrawInvest": None,
        "receiveInvestIncome": None,
        "disposalLongAsset": None,
        "totalInvestInflow": None,
        "constructLongAsset": _fuyao_abs_yi(row.get("pay_fixed_assets_etc_cash")),
        "investPayCash": None,
        "obtainSubsidiaryOther": None,
        "totalInvestOutflow": None,
        "netCashInvest": _fuyao_yi(row.get("invest_cash_flow_net")),
        "acceptInvestCash": None,
        "receiveLoanCash": None,
        "issueBond": None,
        "totalFinanceInflow": None,
        "payDebtCash": None,
        "assignDividendProfit": _fuyao_abs_yi(row.get("pay_dividends_profits_interest_cash")),
        "payOtherFinance": None,
        "totalFinanceOutflow": None,
        "netCashFinance": _fuyao_yi(row.get("financing_cash_flow_net")),
        "rateChangeEffect": None,
        "cceAdd": _fuyao_yi(row.get("cash_equivalents_net_addition")),
        "beginCce": None,
        "endCce": None,
        "faIrDepr": None,
        "iaAmortize": None,
        "lpeAmortize": None,
    }


def _build_fuyao_fallback_bundle(
    spec: dict[str, str],
    inc_q: list[dict[str, Any]],
    inc_a: list[dict[str, Any]],
    bal_q: list[dict[str, Any]],
    bal_a: list[dict[str, Any]],
    cf_q: list[dict[str, Any]],
    cf_a: list[dict[str, Any]],
    now_iso: str,
) -> dict[str, Any] | None:
    recent_inc = _dedupe_desc([_map_fuyao_income(r, "quarterly") for r in inc_q], 4)
    ann_inc = _dedupe_desc([_map_fuyao_income(r, "annual") for r in inc_a], 5)
    recent_bal = _dedupe_desc([_map_fuyao_balance(r, "quarterly") for r in bal_q], 4)
    ann_bal = _dedupe_desc([_map_fuyao_balance(r, "annual") for r in bal_a], 5)
    recent_cf = _dedupe_desc([_map_fuyao_cashflow(r, "quarterly") for r in cf_q], 4)
    ann_cf = _dedupe_desc([_map_fuyao_cashflow(r, "annual") for r in cf_a], 5)
    if not recent_inc and not ann_inc:
        return None
    top_inc = recent_inc[0] if recent_inc else ann_inc[0]
    return {
        "code": spec["code"],
        "secucode": f"{spec['code']}.{spec['exch']}",
        "exch": spec["exch"],
        "name": spec["name"],
        "currency": "CNY",
        "orgType": "general",
        "orgTypeLabel": "通用",
        "source": "fuyao_fallback",
        "fetchedAt": now_iso,
        "latestReportDate": top_inc["reportDate"],
        "latestNoticeDate": top_inc.get("noticeDate"),
        "recentIncome": recent_inc,
        "recentBalance": recent_bal,
        "recentCashflow": recent_cf,
        "annualIncome": ann_inc,
        "annualBalance": ann_bal,
        "annualCashflow": ann_cf,
        "bankMetrics": [],
        "previews": [],
        "warnings": [
            "东财主源本次暂不可用，已由同花顺扶摇批量接口备源生成；细分科目与行业监管指标可能缺失，已保留为空值。"
        ],
    }


def _compute_cross_check(
    em_bundle: dict[str, Any],
    fuyao_inc_rows: list[dict[str, Any]],
    fuyao_cf_rows: list[dict[str, Any]],
    checked_at: str,
) -> tuple[dict[str, Any] | None, str | None]:
    recent_inc = em_bundle.get("recentIncome") or []
    recent_cf = em_bundle.get("recentCashflow") or []
    if not recent_inc:
        return None, None
    em_inc = recent_inc[0]
    target_rd = em_inc.get("reportDate", "")
    if not target_rd:
        return None, None

    ths_inc = next((r for r in fuyao_inc_rows if _ms_to_cst_date(r.get("period_end_ms")) == target_rd), None)
    ths_cf = next((r for r in fuyao_cf_rows if _ms_to_cst_date(r.get("period_end_ms")) == target_rd), None)
    em_cf = next((r for r in recent_cf if r.get("reportDate") == target_rd), None)

    comparisons: list[tuple[str, str, float | None, float | None]] = []
    if ths_inc is not None:
        comparisons.append((
            "operateIncome",
            "营业收入",
            to_float_or_none(em_inc.get("operateIncome")),
            _fuyao_yi(ths_inc.get("operating_income")),
        ))
        comparisons.append((
            "parentNetProfit",
            "归母净利润",
            to_float_or_none(em_inc.get("parentNetProfit")),
            _fuyao_yi(ths_inc.get("parent_holder_net_profit")),
        ))
    if ths_cf is not None and em_cf is not None:
        comparisons.append((
            "netCashOperate",
            "经营现金流净额",
            to_float_or_none(em_cf.get("netCashOperate")),
            _fuyao_yi(ths_cf.get("act_cash_flow_net")),
        ))

    diffs: list[dict[str, Any]] = []
    max_rel = 0.0
    all_matched = True
    for metric, label, em_val, ths_val in comparisons:
        if em_val is None or ths_val is None:
            continue
        abs_diff = abs(em_val - ths_val)
        denom = max(abs(em_val), abs(ths_val), 1.0)
        rel = abs_diff / denom
        if not (rel <= 0.01 or abs_diff <= 0.05):
            all_matched = False
        if rel > max_rel:
            max_rel = rel
        diffs.append({
            "metric": metric,
            "label": label,
            "emYi": round(em_val, 4),
            "thsYi": round(ths_val, 4),
            "absDiffYi": round(abs_diff, 4),
            "relDiffPct": round(rel * 100.0, 2),
        })

    if not diffs:
        return None, None

    if all_matched:
        status = "matched"
        warning: str | None = None
    elif max_rel <= 0.05:
        status = "minor_diff"
        warning = None
    else:
        status = "mismatch"
        detail = "；".join(
            f"{d['label']} 东财{d['emYi']:.2f}亿 vs 扶摇{d['thsYi']:.2f}亿({d['relDiffPct']:.2f}%)"
            for d in diffs
            if d["relDiffPct"] > 1.0 and d["absDiffYi"] > 0.05
        )
        warning = f"同花顺扶摇交叉核验提示差异（{target_rd}）：{detail}，请以交易所正式公告为准。"

    return (
        {
            "source": "fuyao",
            "reportDate": target_rd,
            "checkedAt": checked_at,
            "status": status,
            "diffs": diffs,
        },
        warning,
    )


def _is_fresh(entry: dict[str, Any] | None, now: datetime) -> bool:
    if not entry:
        return False
    ts = entry.get("fetched_at")
    if not isinstance(ts, str):
        return False
    try:
        dt = datetime.fromisoformat(ts.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return (now - dt) < timedelta(days=REFRESH_DAYS)
    except ValueError:
        return False


def main() -> int:
    parser = argparse.ArgumentParser(description="Incrementally update financial statement snapshots.")
    parser.add_argument("--limit", type=int, default=0, help="Only process first N companies (0 = all).")
    parser.add_argument("--codes", type=str, default="", help="Comma-separated codes to update.")
    parser.add_argument("--force", action="store_true", help="Ignore freshness cache and refetch.")
    parser.add_argument(
        "--no-fuyao-crosscheck",
        action="store_true",
        help="Skip Tonghuashun Fuyao incremental cross-check for newly updated A-share bundles.",
    )
    args = parser.parse_args()

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    pool = load_company_pool()
    if args.codes:
        want = {c.strip().upper() for c in args.codes.split(",") if c.strip()}
        pool = [s for s in pool if s["code"].upper() in want]
    if args.limit and args.limit > 0:
        pool = pool[: args.limit]

    now = datetime.now(timezone.utc)
    now_iso = now.isoformat(timespec="seconds")

    prev_index: dict[str, Any] = {}
    if INDEX_PATH.exists():
        try:
            prev_index = json.loads(INDEX_PATH.read_text(encoding="utf-8"))
        except Exception:
            prev_index = {}
    prev_items: dict[str, dict[str, Any]] = prev_index.get("items", {}) if isinstance(prev_index.get("items"), dict) else {}
    items_out: dict[str, dict[str, Any]] = dict(prev_items)

    updated = 0
    skipped = 0
    failed = 0
    failed_ashares: list[dict[str, str]] = []
    updated_em_bundles: dict[str, tuple[dict[str, Any], Path]] = {}
    fuyao_requests = 0
    fuyao_fallback_count = 0
    fuyao_crosschecked_count = 0

    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
        "Referer": "https://emweb.securities.eastmoney.com/",
    }

    with httpx.Client(timeout=15.0, headers=headers, follow_redirects=True) as client:
        for spec in pool:
            code = spec["code"]
            exch = spec["exch"]
            name = spec["name"]
            out_file = OUT_DIR / f"{code}.json"
            prev = prev_items.get(code)
            fresh = (not args.force) and out_file.exists() and _is_fresh(prev, now)

            try:
                if exch == "HK":
                    if fresh:
                        skipped += 1
                        continue
                    bundle = fetch_hk_bundle(client, code, name, now_iso)
                else:
                    secucode = f"{code}.{exch}"
                    main_rows = _fetch_rows(
                        client,
                        "RPT_F10_FINANCE_MAINFINADATA",
                        MAIN_COLUMNS,
                        f'(SECUCODE="{secucode}")',
                        8,
                    )
                    if not main_rows:
                        raise RuntimeError(f"Empty MAINFINADATA for {secucode}")
                    latest_rd = _date(main_rows[0].get("REPORT_DATE"))
                    latest_nd = _opt_date(main_rows[0].get("NOTICE_DATE"))
                    if (
                        fresh
                        and prev
                        and prev.get("latest_report_date") == latest_rd
                        and prev.get("latest_notice_date") == latest_nd
                    ):
                        skipped += 1
                        continue
                    bundle = fetch_ashare_bundle(client, code, exch, name, main_rows, now_iso)

                _write_json_atomic(out_file, bundle)
                items_out[code] = {
                    "code": code,
                    "exch": exch,
                    "name": bundle["name"],
                    "org_type": bundle["orgType"],
                    "latest_report_date": bundle["latestReportDate"],
                    "latest_notice_date": bundle["latestNoticeDate"],
                    "fetched_at": now_iso,
                }
                if exch in {"SH", "SZ"}:
                    updated_em_bundles[f"{code}.{exch}"] = (bundle, out_file)
                updated += 1
                print(f"[OK] {code}.{exch} {bundle['name']} ({bundle['orgTypeLabel']}) latest={bundle['latestReportDate']}")
                time.sleep(REQUEST_DELAY_SEC)
            except Exception as exc:  # noqa: BLE001
                failed += 1
                if exch in {"SH", "SZ"}:
                    failed_ashares.append(spec)
                print(f"[WARN] {code}.{exch} {name}: {exc}", file=sys.stderr)

    # Zero-waste Fuyao integration: only construct client when fallback or incremental cross-check is actually needed.
    need_crosscheck = bool(updated_em_bundles) and not args.no_fuyao_crosscheck
    if failed_ashares or need_crosscheck:
        try:
            with FuyaoClient() as fuyao:
                # 1) Automatic fallback for A-shares that failed EastMoney
                for chunk in _chunks(failed_ashares, FUYAO_BATCH_SIZE):
                    thscodes = [f"{s['code']}.{s['exch']}" for s in chunk]
                    try:
                        inc_q_map = _extract_batch_groups(fuyao.income_statements_batch(thscodes, period="quarterly", limit=4))
                        inc_a_map = _extract_batch_groups(fuyao.income_statements_batch(thscodes, period="annual", limit=5))
                        bal_q_map = _extract_batch_groups(fuyao.balance_sheets_batch(thscodes, period="quarterly", limit=4))
                        bal_a_map = _extract_batch_groups(fuyao.balance_sheets_batch(thscodes, period="annual", limit=5))
                        cf_q_map = _extract_batch_groups(fuyao.cash_flow_statements_batch(thscodes, period="quarterly", limit=4))
                        cf_a_map = _extract_batch_groups(fuyao.cash_flow_statements_batch(thscodes, period="annual", limit=5))
                    except FuyaoDailyLimitError as exc:
                        print(f"[WARN] Fuyao fallback stopped on daily_limited: {exc}", file=sys.stderr)
                        break
                    except FuyaoApiError as exc:
                        print(f"[WARN] Fuyao fallback batch failed ({','.join(thscodes)}): {exc}", file=sys.stderr)
                        continue

                    for spec in chunk:
                        tc = f"{spec['code']}.{spec['exch']}"
                        bundle = _build_fuyao_fallback_bundle(
                            spec,
                            inc_q_map.get(tc, []),
                            inc_a_map.get(tc, []),
                            bal_q_map.get(tc, []),
                            bal_a_map.get(tc, []),
                            cf_q_map.get(tc, []),
                            cf_a_map.get(tc, []),
                            now_iso,
                        )
                        if not bundle:
                            continue
                        _write_json_atomic(OUT_DIR / f"{spec['code']}.json", bundle)
                        items_out[spec["code"]] = {
                            "code": spec["code"],
                            "exch": spec["exch"],
                            "name": bundle["name"],
                            "org_type": bundle["orgType"],
                            "latest_report_date": bundle["latestReportDate"],
                            "latest_notice_date": bundle["latestNoticeDate"],
                            "fetched_at": now_iso,
                        }
                        fuyao_fallback_count += 1
                        updated += 1
                        failed = max(0, failed - 1)
                        print(f"[FALLBACK] {tc} {bundle['name']} latest={bundle['latestReportDate']} (fuyao)")

                # 2) Zero-waste incremental cross-check ONLY for A-share bundles newly updated this run
                if need_crosscheck and not fuyao.daily_limited:
                    for chunk_codes in _chunks(list(updated_em_bundles.keys()), FUYAO_BATCH_SIZE):
                        try:
                            inc_map = _extract_batch_groups(fuyao.income_statements_batch(chunk_codes, period="quarterly", limit=1))
                            cf_map = _extract_batch_groups(fuyao.cash_flow_statements_batch(chunk_codes, period="quarterly", limit=1))
                        except FuyaoDailyLimitError as exc:
                            print(f"[WARN] Fuyao cross-check stopped on daily_limited: {exc}", file=sys.stderr)
                            break
                        except FuyaoApiError as exc:
                            print(f"[WARN] Fuyao cross-check batch failed ({','.join(chunk_codes)}): {exc}", file=sys.stderr)
                            continue

                        for tc in chunk_codes:
                            bundle, out_file = updated_em_bundles[tc]
                            cc, warn = _compute_cross_check(
                                bundle,
                                inc_map.get(tc, []),
                                cf_map.get(tc, []),
                                now_iso,
                            )
                            if not cc:
                                continue
                            bundle["crossCheck"] = cc
                            if warn and warn not in bundle["warnings"]:
                                bundle["warnings"].append(warn)
                            _write_json_atomic(out_file, bundle)
                            fuyao_crosschecked_count += 1
                            print(f"[XCHECK] {tc} {bundle['name']} status={cc['status']} rd={cc['reportDate']}")

                fuyao_requests = fuyao.request_count
        except FuyaoMissingKeyError:
            print("[INFO] HITHINK_FINANCE_API_KEY not configured; skipped Fuyao fallback/cross-check.")

    index_payload = {
        "meta": {
            "generated_at": now_iso,
            "target_count": len(load_company_pool()),
            "cached_count": len(items_out),
            "updated_this_run": updated,
            "skipped_this_run": skipped,
            "failed_this_run": failed,
            "fuyao_requests": fuyao_requests,
            "fuyao_fallback_count": fuyao_fallback_count,
            "fuyao_crosschecked_count": fuyao_crosschecked_count,
            "source": "eastmoney_datacenter_f10+fuyao_batch" if fuyao_fallback_count > 0 else "eastmoney_datacenter_f10",
            "version": "financials-v1",
        },
        "items": items_out,
    }
    _write_json_atomic(INDEX_PATH, index_payload)
    print(
        f"[DONE] financials updated={updated} skipped={skipped} failed={failed} "
        f"cached={len(items_out)} fuyao_req={fuyao_requests} "
        f"fallback={fuyao_fallback_count} crosschecked={fuyao_crosschecked_count}"
    )
    return 0 if (updated + skipped) > 0 or len(pool) == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
