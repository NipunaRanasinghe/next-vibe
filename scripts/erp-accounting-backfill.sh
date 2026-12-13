#!/usr/bin/env bash
set -euo pipefail

usage() {
  printf 'Usage: %s COMPANY_UUID FROM_DAY THROUGH_DAY [--whop | --prepare-sales | --correct-cash-revenue | --rebuild-stripe-payments | --void-checkout-drafts | --annotate-invoices | --redate-invoices | --supplier-bills FILE | --supplier-documents FILE --reviewer UUID] [--apply REVIEWED_PLAN_SHA256]\n' "$0" >&2
  exit 2
}

[[ $# -ge 3 && $1 =~ ^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$ ]] || usage
company_id=$1
from_day=$2
through_day=$3
shift 3
supplier_bills=
supplier_documents=
reviewer=
prepare_sales=
approved_digest=
while [[ $# -gt 0 ]]; do
  if [[ $1 == --whop || $1 == --prepare-sales || $1 == --correct-cash-revenue || $1 == --rebuild-stripe-payments || $1 == --void-checkout-drafts || $1 == --annotate-invoices || $1 == --redate-invoices ]]; then
    [[ -z "$prepare_sales" ]] || usage
    prepare_sales=$1
    shift
    continue
  fi
  [[ $# -ge 2 && -n $2 ]] || usage
  case $1 in
    --supplier-bills) [[ -z "$supplier_bills" && -r $2 && -f $2 ]] || usage; supplier_bills=$2 ;;
    --supplier-documents) [[ -z "$supplier_documents" && -r $2 && -f $2 ]] || usage; supplier_documents=$2 ;;
    --reviewer) [[ -z "$reviewer" && $2 =~ ^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$ ]] || usage; reviewer=$2 ;;
    --apply) [[ -z "$approved_digest" && $2 =~ ^[a-f0-9]{64}$ ]] || usage; approved_digest=$2 ;;
    *) usage ;;
  esac
  shift 2
done

if [[ -n "$supplier_documents" ]]; then
  [[ -n "$reviewer" && -z "$supplier_bills" && -z "$prepare_sales" ]] || usage
else
  [[ -z "$reviewer" && ( -z "$prepare_sales" || -z "$supplier_bills" ) ]] || usage
fi
# Run on the backup workstation. Docker streams stdout over its SSH transport.
# A local Docker socket on a production host would leave the dump on that host.
if [[ -n "$approved_digest" && ( ${DOCKER_HOST:-} != ssh://* || -n ${DOCKER_CONTEXT:-} ) ]]; then
  printf 'Apply from the backup workstation with DOCKER_HOST=ssh://<production-alias> and DOCKER_CONTEXT unset.\n' >&2
  exit 2
fi
backfill=(bun scripts/erp-accounting-backfill.ts)
if [[ -n "$prepare_sales" ]]; then
  backfill+=("$prepare_sales")
fi
backfill+=("$company_id" "$from_day" "$through_day")

app_container=${ERP_APP_CONTAINER:-next-vibe-app}
pg_container=${ERP_PG_CONTAINER:-prod-postgres}
docker exec "$app_container" test -r /app/scripts/erp-accounting-backfill.ts
if [[ "$prepare_sales" == --correct-cash-revenue ]]; then
  docker exec "$app_container" test -r /app/scripts/erp-accounting-cash-revenue.ts
fi
if [[ "$prepare_sales" == --rebuild-stripe-payments || "$prepare_sales" == --void-checkout-drafts || "$prepare_sales" == --annotate-invoices || "$prepare_sales" == --redate-invoices ]]; then
  docker exec "$app_container" test -r /app/scripts/erp-accounting-stripe-rebuild.ts
fi
if [[ -n "$supplier_documents" ]]; then
  docker exec "$app_container" test -r /app/scripts/erp-accounting-supplier-import.ts
fi
app_args=(-w /app)
pg_args=(-e "ERP_PG_USER=${ERP_PG_USER:-}" -e "ERP_PG_DATABASE=${ERP_PG_DATABASE:-}")

verify_primary() {
  local app_fingerprint pg_fingerprint
  app_fingerprint=$(docker exec -w /app "$app_container" bun scripts/erp-accounting-backfill.ts --database-fingerprint "$company_id")
  pg_fingerprint=$(docker exec -i "${pg_args[@]}" "$pg_container" sh -ec '
    user=${ERP_PG_USER:-${POSTGRES_USER:-postgres}}
    database=${ERP_PG_DATABASE:-${POSTGRES_DB:-$user}}
    exec psql -X -U "$user" -d "$database" -v ON_ERROR_STOP=1 -At -v company_id="$1"
  ' sh "$company_id" <<'SQL'
select md5(current_database() || '|' || extract(epoch from pg_postmaster_start_time())::text || '|' || id::text)
from companies where id = :'company_id'::uuid and not pg_is_in_recovery();
SQL
  )
  if [[ ! "$app_fingerprint" =~ ^[a-f0-9]{32}$ || "$app_fingerprint" != "$pg_fingerprint" ]]; then
    printf 'The app and backup target must use the same writable database and company.\n' >&2
    exit 2
  fi
  printf '%s\n' "$app_fingerprint"
}

if [[ -n "$supplier_bills" ]]; then
  reviewed_bills=$(< "$supplier_bills")
  supplier_state() {
    printf '%s\n' "$reviewed_bills" | docker exec -i "${app_args[@]}" "$app_container" \
      bun scripts/erp-accounting-backfill.ts --supplier-plan-state "$company_id" "$from_day" "$through_day"
  }
  reviewed_state=$(supplier_state)
  [[ "$reviewed_state" =~ ^[a-f0-9]{64}$ ]] || usage
  supplier_args=(bun src/vibe/platforms/cli/vibe-runtime.ts supplier-costs-run
    "--companyId=$company_id" "--from=$from_day" "--through=$through_day"
    '--scanMailbox=false' "--reviewedBills=$reviewed_bills" -o json)
  supplier_digest=$(printf '%s\n' "$reviewed_state" "$reviewed_bills" | sha256sum)
  supplier_digest=${supplier_digest%% *}
  if [[ -n "$approved_digest" && "$approved_digest" != "$supplier_digest" ]]; then
    printf 'The supplier review list or accounting state changed. Run the preview again.\n' >&2
    exit 2
  fi
  docker exec "${app_args[@]}" "$app_container" "${supplier_args[@]}" --dryRun=true
  if [[ $(supplier_state) != "$reviewed_state" ]]; then
    printf 'The bills or accounting state changed during preview.\n' >&2
    exit 2
  fi
  printf 'Supplier review list digest %s\n' "$supplier_digest"
  if [[ -z "$approved_digest" ]]; then
    exit 0
  fi
fi

if [[ -n "$approved_digest" ]]; then
  fingerprint=$(verify_primary)
  umask 077
  backup_dir=${ERP_BACKUP_DIR:-"$HOME/backups/from-servers"}
  install -d -m 0700 -- "$backup_dir"
  partial=$(mktemp --suffix=.partial "$backup_dir/pre-backfill-XXXXXXXXXX")
  trap 'find "$partial" -type f -delete' EXIT
  backup=${partial%.partial}.dump
  docker exec "${pg_args[@]}" "$pg_container" sh -ec '
    user=${ERP_PG_USER:-${POSTGRES_USER:-postgres}}
    database=${ERP_PG_DATABASE:-${POSTGRES_DB:-$user}}
    exec pg_dump -U "$user" -d "$database" --format=custom
  ' > "$partial"
  test -s "$partial"
  if command -v pg_restore >/dev/null; then
    pg_restore --file=/dev/null "$partial"
  else
    # Match the server's archive format with its installed PostgreSQL tools.
    docker exec -i "$pg_container" pg_restore --file=/dev/null < "$partial"
  fi
  mv -- "$partial" "$backup"
  trap - EXIT
  sha256sum -- "$backup" > "$backup.sha256"
  sha256sum --check --status "$backup.sha256"
  if [[ $(verify_primary) != "$fingerprint" ]]; then
    printf 'The primary database changed while taking the backup.\n' >&2
    exit 2
  fi
  # Match only this wrapper's files, and expire them only after a new verified dump.
  find "$backup_dir" -maxdepth 1 -type f -name 'pre-backfill-*.dump' -mmin +4320 -print0 |
    while IFS= read -r -d '' expired; do
      unlink -- "$expired"
      if [[ -f $expired.sha256 ]]; then unlink -- "$expired.sha256"; fi
    done
  printf 'Verified pre-backfill archive %s\n' "$backup"
  app_args+=(-e ERP_BACKFILL_BACKUP_VERIFIED=true -e "ERP_SUPPLIER_BACKUP_FINGERPRINT=$fingerprint")
  backfill+=("$approved_digest")
fi

if [[ -n "$supplier_documents" ]]; then
  supplier_import=(bun scripts/erp-accounting-supplier-import.ts)
  if [[ -n "$approved_digest" ]]; then
    supplier_import+=(--apply "$company_id" "$from_day" "$through_day" "$reviewer" "$approved_digest")
  else
    supplier_import+=(--preview "$company_id" "$from_day" "$through_day" "$reviewer")
  fi
  exec docker exec -i "${app_args[@]}" "$app_container" "${supplier_import[@]}" < "$supplier_documents"
fi

if [[ -n "$supplier_bills" ]]; then
  if [[ $(supplier_state) != "$reviewed_state" ]]; then
    printf 'The bills or accounting state changed after the backup.\n' >&2
    exit 2
  fi
  exec docker exec "${app_args[@]}" "$app_container" "${supplier_args[@]}" --dryRun=false
fi
exec docker exec "${app_args[@]}" "$app_container" "${backfill[@]}"
