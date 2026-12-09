#!/usr/bin/env python3
import hashlib, json, pathlib, sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
errors = []

for path in sorted((ROOT / 'data').glob('20??-??-??.json')):
    try:
        doc = json.loads(path.read_text(encoding='utf-8'))
        if 'study' not in doc:
            errors.append(f'{path.name}: missing study')
        if 'generation' not in doc:
            errors.append(f'{path.name}: missing generation')

        src = doc.get('source') or {}
        # Generated daily files carry the complete verified source package.
        # A deliberately locked, manually curated commentary may leave source
        # empty because the browser independently verifies the live Gurbani.
        if src.get('range_sha256'):
            lines = src.get('lines') or []
            if not lines:
                errors.append(f'{path.name}: source hash present but source lines missing')
            else:
                actual = hashlib.sha256('\n'.join(x['gurmukhi'] for x in lines).encode()).hexdigest()
                if actual != src['range_sha256']:
                    errors.append(f'{path.name}: source hash mismatch')
        elif not doc.get('generation', {}).get('locked'):
            errors.append(f'{path.name}: unlocked lesson is missing verified source data')
    except Exception as exc:
        errors.append(f'{path.name}: {exc}')

if errors:
    print('\n'.join(errors), file=sys.stderr)
    sys.exit(1)

print('Repository data validation passed.')
