# pose.js 와 같은 식으로 지표 계산 → 프로 분포
import sys, json, math
import numpy as np
D = json.load(open(sys.argv[1]))
NOSE, LS, RS, LH, RH, LK, RK, LA, RA = 0, 11, 12, 23, 24, 25, 26, 27, 28
mid = lambda a, b: ((a[0]+b[0])/2, (a[1]+b[1])/2)
def near(P, i, w=2):
    for d in range(w+1):
        for k in (i-d, i+d):
            if str(k) in P: return P[str(k)]
    return None
out = {k: [] for k in ['head', 'headUp', 'headDown', 'keep', 'push', 'bend', 'flex', 'turn', 'finBend']}
used = 0
for r in D:
    P, ev = r['P'], r['ev']
    p0, pi, pf = near(P, ev[0]), near(P, ev[5]), near(P, ev[7])
    if not p0 or not pi: continue
    if min(p0[j][2] for j in (NOSE, LH, RH, LS, RS)) < 0.5: continue
    hip = lambda p: mid(p[LH], p[RH]); sh = lambda p: mid(p[LS], p[RS])
    torso = math.hypot(sh(p0)[0]-hip(p0)[0], sh(p0)[1]-hip(p0)[1]) or 0.15
    cm = lambda d: d / torso * 50
    fwd = 1 if p0[NOSE][0] - sh(p0)[0] > 0 else -1
    bend = lambda p: math.degrees(math.atan2((sh(p)[0]-hip(p)[0])*fwd, hip(p)[1]-sh(p)[1]))
    seq = [P[k] for k in P if ev[0] <= int(k) <= ev[5]]
    up = max(cm(p0[NOSE][1]-p[NOSE][1]) for p in seq); down = max(-cm(p0[NOSE][1]-p[NOSE][1]) for p in seq)
    up, down = max(up, 0), max(down, 0)
    out['headUp'].append(up); out['headDown'].append(down); out['head'].append(up if up >= down else -down)
    out['keep'].append(bend(p0) - bend(pi))
    out['push'].append(cm((hip(pi)[0]-hip(p0)[0])*fwd))
    out['bend'].append(bend(p0))
    def knee(h, k, a):
        v1 = (h[0]-k[0], h[1]-k[1]); v2 = (a[0]-k[0], a[1]-k[1])
        c = (v1[0]*v2[0]+v1[1]*v2[1]) / ((math.hypot(*v1)*math.hypot(*v2)) or 1)
        return math.degrees(math.acos(max(-1, min(1, c))))
    out['flex'].append(180 - (knee(p0[LH], p0[LK], p0[LA]) + knee(p0[RH], p0[RK], p0[RA])) / 2)
    if pf:
        out['turn'].append(abs(pf[LS][0]-pf[RS][0]) / torso)
        out['finBend'].append(bend(pf))
    used += 1
print('swings used', used, 'of', len(D))
for k, v in out.items():
    a = np.array(v)
    print(f"{k:8s} n={len(a):3d} p5={np.percentile(a,5):6.1f} p10={np.percentile(a,10):6.1f} p25={np.percentile(a,25):6.1f} med={np.median(a):6.1f} p75={np.percentile(a,75):6.1f} p90={np.percentile(a,90):6.1f} p95={np.percentile(a,95):6.1f}")
