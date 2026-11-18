"""Extract adult personas from one Nemotron-Personas-USA shard into compact JSON.

Run: uv run --with 'pyarrow>=21' python -I scripts/extract_personas.py data/raw/nemotron-00000.parquet
Source: NVIDIA Nemotron-Personas-USA (CC BY 4.0). We keep only what the engine needs.
"""
import json, re, sys, ast
import pyarrow.parquet as pq

src = sys.argv[1]
TEXT_LIMIT = 20000  # persona text kept for the first N adults (dots you can click / interview)

cols = ['uuid', 'sex', 'age', 'marital_status', 'education_level', 'bachelors_field', 'occupation',
        'state', 'city', 'zipcode', 'hobbies_and_interests_list', 'persona', 'cultural_background',
        'professional_persona']
t = pq.read_table(src, columns=cols).to_pylist()

EDU = ['less_than_9th', '9th_12th_no_diploma', 'high_school', 'some_college', 'associates', 'bachelors', 'graduate']
MAR = ['never_married', 'married_present', 'divorced', 'widowed', 'separated']
BIG_CITIES = set("""New York,Los Angeles,Chicago,Houston,Phoenix,Philadelphia,San Antonio,San Diego,Dallas,San Jose,
Austin,Jacksonville,Fort Worth,Columbus,Charlotte,San Francisco,Indianapolis,Seattle,Denver,Washington,Boston,
El Paso,Nashville,Detroit,Oklahoma City,Portland,Las Vegas,Memphis,Louisville,Baltimore,Milwaukee,Albuquerque,
Tucson,Fresno,Mesa,Sacramento,Atlanta,Kansas City,Colorado Springs,Omaha,Raleigh,Miami,Long Beach,Virginia Beach,
Oakland,Minneapolis,Tulsa,Tampa,Arlington,New Orleans,Wichita,Cleveland,Bakersfield,Aurora,Anaheim,Honolulu,
Santa Ana,Riverside,Corpus Christi,Lexington,Henderson,Stockton,Saint Paul,St. Paul,Cincinnati,St. Louis,Pittsburgh,
Greensboro,Lincoln,Anchorage,Plano,Orlando,Irvine,Newark,Durham,Chula Vista,Toledo,Fort Wayne,St. Petersburg,
Laredo,Jersey City,Chandler,Madison,Lubbock,Scottsdale,Reno,Buffalo,Gilbert,Glendale,North Las Vegas,Winston-Salem,
Chesapeake,Norfolk,Fremont,Garland,Irving,Hialeah,Richmond,Boise,Spokane,Baton Rouge,Brooklyn,Bronx,Queens""".replace('\n', '').split(','))

def has(text, words):
    t = text.lower()
    return any(w in t for w in words)

TV = ['binge', 'netflix', 'tv series', 'tv show', 'television', 'movie', 'film', 'streaming', 'documentar', 'anime',
      'sitcom', 'reality tv', 'true crime', 'k-drama', 'cinema']
SPORT = ['football', 'basketball', 'baseball', 'soccer', 'hockey', 'nfl', 'nba', 'sports', 'golf', 'nascar', 'ufc', 'wrestling']
GAME = ['video game', 'gaming', 'esports', 'playstation', 'xbox', 'nintendo', 'twitch']
FAITH = ['church', 'catholic', 'baptist', 'evangelical', 'faith', 'pastor', 'bible', 'mosque', 'synagogue',
         'methodist', 'lutheran', 'pentecostal', 'mormon', 'latter-day', 'devout', 'prayer']
FRUGAL = ['frugal', 'budget', 'thrift', 'coupon', 'bargain', 'penny', 'saving money', 'deal-hunting', 'deal hunting']
OUTDOOR = ['hunting', 'fishing', 'camping', 'hiking', 'farm', 'ranch', 'gardening', 'outdoors']
HISP = ['mexican', 'puerto ric', 'cuban', 'dominican', 'salvador', 'guatemal', 'colombian', 'latino', 'latina', 'hispanic', 'spanish-speaking']
BLACK = ['african american', 'african-american', 'black ', 'black community', 'hbcu']
ASIAN = ['chinese', 'korean', 'vietnamese', 'filipino', 'indian-american', 'indian american', 'japanese', 'taiwanese', 'asian']

out = {k: [] for k in ['age', 'sex', 'edu', 'mar', 'field', 'occ', 'state', 'big', 'tv', 'sport', 'game', 'faith',
                       'frugal', 'outdoor', 'eth']}
occ_index, occ_list, state_index, state_list = {}, [], {}, []
texts = []
for r in t:
    try:
        age = int(r['age'])
    except (TypeError, ValueError):
        continue
    if age < 18:
        continue
    hob = r['hobbies_and_interests_list'] or '[]'
    try:
        hob_list = ast.literal_eval(hob)
    except Exception:
        hob_list = []
    hob_text = ' '.join(hob_list)
    cult = r['cultural_background'] or ''
    pers = r['persona'] or ''
    blob = f"{hob_text} {pers} {cult}"
    occ = r['occupation'] or 'unknown'
    if occ not in occ_index:
        occ_index[occ] = len(occ_list); occ_list.append(occ)
    st = r['state'] or 'NA'
    if st not in state_index:
        state_index[st] = len(state_list); state_list.append(st)
    eth = 1 if has(cult, HISP) else 2 if has(cult, BLACK) else 3 if has(cult, ASIAN) else 0
    out['age'].append(age)
    out['sex'].append(1 if r['sex'] == 'Female' else 0)
    out['edu'].append(EDU.index(r['education_level']) if r['education_level'] in EDU else 2)
    out['mar'].append(MAR.index(r['marital_status']) if r['marital_status'] in MAR else 0)
    out['field'].append(r['bachelors_field'] or '')
    out['occ'].append(occ_index[occ])
    out['state'].append(state_index[st])
    out['big'].append(1 if (r['city'] or '') in BIG_CITIES else 0)
    out['tv'].append(1 if has(hob_text, TV) else 0)
    out['sport'].append(1 if has(hob_text, SPORT) else 0)
    out['game'].append(1 if has(hob_text, GAME) else 0)
    out['faith'].append(1 if has(blob, FAITH) else 0)
    out['frugal'].append(1 if has(blob, FRUGAL) else 0)
    out['outdoor'].append(1 if has(hob_text, OUTDOOR) else 0)
    out['eth'].append(eth)
    if len(texts) < TEXT_LIMIT:
        name = re.split(r'\s+(is|was|,)\s', pers, maxsplit=1)[0][:40]
        texts.append({'id': r['uuid'], 'name': name, 'city': r['city'], 'state': st,
                      'occupation': occ.replace('_', ' '), 'persona': pers,
                      'background': cult[:600], 'work': (r['professional_persona'] or '')[:400],
                      'hobbies': hob_list[:8]})

meta = {'source': 'nvidia/Nemotron-Personas-USA (CC BY 4.0), shard 00000', 'n': len(out['age']),
        'edu_levels': EDU, 'marital': MAR, 'occupations': occ_list, 'states': state_list,
        'eth_codes': ['other/white', 'hispanic', 'black', 'asian'],
        'note': 'eth/faith/tv/sport flags are keyword matches on persona text (guessed, not survey fields)'}
json.dump({'meta': meta, 'cols': out}, open('data/personas.json', 'w'), separators=(',', ':'))
json.dump(texts, open('data/persona_text.json', 'w'), separators=(',', ':'), ensure_ascii=False)
print('adults', meta['n'], 'texts', len(texts), 'occupations', len(occ_list))
for k in ['tv', 'sport', 'game', 'faith', 'frugal', 'big']:
    print(k, round(sum(out[k]) / meta['n'], 3))
print('eth', [round(out['eth'].count(i) / meta['n'], 3) for i in range(4)])
