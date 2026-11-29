#!/usr/bin/env python3
"""Compare the agent_* objects of a local database with Production's.

stdin:  the result of supabase/diagnostics/agent_tables_inventory.sql,
        tab-separated (psql -A -t -F $'\\t'): section, object, detail (JSON).
fixture: supabase/tests/fixtures/production_agent_inventory_2026_11_29.json —
        the same query's result on Production, as the owner sent it.

Exit 0 when every table, column, constraint, policy, function, trigger, index
and table privilege is identical. Ignored: row estimates, line endings in
function bodies (Production's are CRLF) and the extension list (the local
shim has none). Extra columns/objects on the local side fail too, unless
--allow-extra PREFIX names them (0038 adds hermes_* to the tables).
"""
import json
import os
import sys

FIXTURE = os.path.join(os.path.dirname(__file__), '..', 'supabase', 'tests', 'fixtures', 'production_agent_inventory_2026_11_29.json')


def normalise(section, detail):
    detail = json.loads(json.dumps(detail))
    if section == 'A table':
        detail.pop('estimated_rows', None)
    if section == 'E function':
        detail['definition'] = detail['definition'].replace('\r\n', '\n')
    return detail


def main():
    with open(FIXTURE, encoding='utf-8') as f:
        prod = {(r['section'], r['object']): r['detail'] for r in json.load(f)}
    local = {}
    for line in sys.stdin:
        line = line.rstrip('\n')
        if not line:
            continue
        section, obj, detail = line.split('\t', 2)
        local[(section, obj)] = json.loads(detail)
    problems = []
    for key in sorted(set(prod) | set(local)):
        if key[0] == 'J extension':
            continue
        a, b = prod.get(key), local.get(key)
        if a is None:
            problems.append(f'only local: {key[0]} {key[1]}')
        elif b is None:
            problems.append(f'only Production: {key[0]} {key[1]}')
        elif normalise(key[0], a) != normalise(key[0], b):
            problems.append(f'differs: {key[0]} {key[1]}')
    if problems:
        print('\n'.join(problems), file=sys.stderr)
        return 1
    print(f'  ok agent_* objects identical to the Production inventory ({len(prod) - 1} rows compared)')
    return 0


if __name__ == '__main__':
    sys.exit(main())
