"""Keep the Pay As You Go account at $0: Always Free only.

1. Quotas (a hard stop): the tenancy can't create more than the Always Free allowance:
   ARM 4 cores / 24 GB, AMD micro 2 instances, 200 GB of disks. Oracle refuses anything beyond it.
2. A $1 monthly budget that emails the account's admin as soon as any charge appears.
Run by .github/workflows/oracle-guard.yml. Prints no OCIDs or e-mail addresses.
"""
import os, sys
import oci
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from create_server import config

cfg = config()
tenancy = cfg["tenancy"]
home = None
idn = oci.identity.IdentityClient(cfg)
for r in idn.list_region_subscriptions(tenancy).data:
    if r.is_home_region:
        home = r.region_name
hcfg = dict(cfg, region=home or cfg["region"])

# ── 1. Quotas ──
QUOTA_NAME = "always-free-only"
# Oracle's own names for the Always Free shapes (they differ by scope, e.g. "...-regional-count"),
# looked up so each gets its Always Free amount and everything else in compute stays at zero.
FREE = {"standard-a1-core": 4, "standard-a1-memory": 24, "standard-e2-micro-core": 2}
names = []
try:
    lim = oci.limits.LimitsClient(hcfg)
    names = [d.name for d in oci.pagination.list_call_get_all_results(lim.list_limit_definitions, tenancy, service_name="compute").data]
except oci.exceptions.ServiceError as e:
    print(f"Limit names: couldn't list ({e.status} {e.code})")
STATEMENTS = ["zero compute-core quotas in tenancy", "zero compute-memory quotas in tenancy"]
for n in names:
    for prefix, amount in FREE.items():
        if n.startswith(prefix) and n.endswith("count"):
            family = "compute-memory" if "memory" in n else "compute-core"
            STATEMENTS.append(f"set {family} quota {n} to {amount} in tenancy")
STATEMENTS.append("set block-storage quota total-storage-gb to 200 in tenancy")
print("Allowed: " + ", ".join(sorted({x.split(' quota ')[1].split(' to ')[0] + '=' + x.split(' to ')[1].split(' ')[0] for x in STATEMENTS if ' quota ' in x and x.startswith('set')})))
try:
    q = oci.limits.QuotasClient(hcfg)
    existing = [x for x in q.list_quotas(tenancy).data if x.name == QUOTA_NAME]
    if existing:
        q.update_quota(existing[0].id, oci.limits.models.UpdateQuotaDetails(statements=STATEMENTS, description="Always Free only"))
        print("Quota: updated (Always Free limits only).")
    else:
        q.create_quota(oci.limits.models.CreateQuotaDetails(compartment_id=tenancy, name=QUOTA_NAME, statements=STATEMENTS, description="Always Free only"))
        print("Quota: created (Always Free limits only).")
except oci.exceptions.ServiceError as e:
    print(f"Quota: couldn't set ({e.status} {e.code}): {(e.message or '')[:160]}")

# ── 2. Budget + alert ──
try:
    user = idn.get_user(cfg["user"]).data
    email = user.email or ""
except Exception:
    email = ""
try:
    b = oci.budget.BudgetClient(hcfg)
    mine = [x for x in b.list_budgets(tenancy, target_type="COMPARTMENT").data if x.display_name == "chessscout-zero"]
    if mine:
        bud = mine[0]
        print("Budget: already there ($1 a month).")
    else:
        bud = b.create_budget(oci.budget.models.CreateBudgetDetails(
            compartment_id=tenancy, display_name="chessscout-zero", description="Alert on any charge",
            amount=1, reset_period="MONTHLY", target_type="COMPARTMENT", targets=[tenancy])).data
        print("Budget: created ($1 a month).")
    rules = b.list_alert_rules(bud.id).data
    if email and not any(r.display_name == "any-charge" for r in rules):
        b.create_alert_rule(bud.id, oci.budget.models.CreateAlertRuleDetails(
            display_name="any-charge", type="ACTUAL", threshold=1, threshold_type="PERCENTAGE",
            recipients=email, message="Oracle charged your account. ChessScout should be $0 (Always Free only). Check Billing now."))
        print("Budget alert: e-mails the account admin when actual spending passes 1 cent.")
    elif not email:
        print("Budget alert: no e-mail on the API user; add one in Oracle (My profile) and run again.")
    else:
        print("Budget alert: already there.")
except oci.exceptions.ServiceError as e:
    print(f"Budget: couldn't set ({e.status} {e.code}): {(e.message or '')[:160]}")
