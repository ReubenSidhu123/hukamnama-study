#!/usr/bin/env python3
import hashlib, json, pathlib, sys
ROOT=pathlib.Path(__file__).resolve().parents[1]
errors=[]
for path in sorted((ROOT/'data').glob('20??-??-??.json')):
    try:
        doc=json.loads(path.read_text(encoding='utf-8'))
        src=doc['source']; lines=src['lines']
        actual=hashlib.sha256('\n'.join(x['gurmukhi'] for x in lines).encode()).hexdigest()
        if actual!=src['range_sha256']: errors.append(f'{path.name}: source hash mismatch')
        for key in ('study','generation'): 
            if key not in doc: errors.append(f'{path.name}: missing {key}')
    except Exception as exc: errors.append(f'{path.name}: {exc}')
if errors:
    print('\n'.join(errors), file=sys.stderr); sys.exit(1)
print('Repository data validation passed.')
