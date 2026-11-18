"""Slim persona cards for the click-a-dot drawer, chunked by 1000 adults (same adult order as personas.json)."""
import json, os, re, sys, ast
import pyarrow.parquet as pq
rows = pq.read_table(sys.argv[1], columns=['uuid','age','city','state','occupation','persona','cultural_background','hobbies_and_interests_list','sex','education_level','marital_status']).to_pylist()
os.makedirs('data/cards', exist_ok=True)
chunk, k, n = [], 0, 0
def flush():
    global chunk, k
    json.dump(chunk, open(f'data/cards/c{k}.json', 'w'), separators=(',', ':'), ensure_ascii=False); k += 1; chunk = []
for r in rows:
    try: age = int(r['age'])
    except: continue
    if age < 18: continue
    try: hob = ast.literal_eval(r['hobbies_and_interests_list'] or '[]')[:5]
    except Exception: hob = []
    pers = r['persona'] or ''
    m = re.match(r"^([A-Z][\w'’.-]+(?:\s+[A-Z][\w'’.-]+){0,2})", pers)
    chunk.append({'name': (m.group(1) if m else pers[:24]), 'age': age, 'sex': r['sex'], 'city': r['city'], 'state': r['state'],
                  'occupation': (r['occupation'] or '').replace('_', ' '), 'edu': (r['education_level'] or '').replace('_', ' '),
                  'marital': (r['marital_status'] or '').replace('_', ' '), 'persona': pers[:400], 'background': (r['cultural_background'] or '')[:420], 'hobbies': hob})
    n += 1
    if len(chunk) == 1000: flush()
if chunk: flush()
print('cards', n, 'chunks', k)
