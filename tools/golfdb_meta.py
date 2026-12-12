import sys, json
from scipy.io import loadmat
x = loadmat(sys.argv[1])
rows=[]
for r in x['golfDB'][0]:
    rows.append(dict(id=int(r[0][0][0]), yt=str(r[1][0]), player=str(r[2][0]), sex=str(r[3][0]), club=str(r[4][0]), view=str(r[5][0]), slow=int(r[6][0][0]), events=[int(v) for v in r[7][0]], bbox=[float(v) for v in r[8][0]]))
json.dump(rows, open(sys.argv[2],'w'))
from collections import Counter
print(len(rows), Counter(r['view'] for r in rows), Counter(r['club'] for r in rows))
print(rows[0])
