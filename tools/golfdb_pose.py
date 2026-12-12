# GolfDB 옆모습(down-the-line) 스윙에서 관절 뽑아 지표 계산
import sys, json, math, cv2, numpy as np
import mediapipe as mp
from mediapipe.tasks.python import vision, BaseOptions
root, model, out = sys.argv[1], sys.argv[2], sys.argv[3]
meta = json.load(open(root + '/meta.json'))
opts = vision.PoseLandmarkerOptions(base_options=BaseOptions(model_asset_path=model), running_mode=vision.RunningMode.VIDEO, num_poses=1)
lm = vision.PoseLandmarker.create_from_options(opts)
NOSE, LS, RS, LH, RH, LK, RK, LA, RA = 0, 11, 12, 23, 24, 25, 26, 27, 28
res = []
ts = 0
for r in meta:
    if r['view'] != 'down-the-line': continue
    ev = [e - r['events'][0] for e in r['events'][1:9]]
    cap = cv2.VideoCapture(f"{root}/vids/videos_160/{r['id']}.mp4")
    frames = []
    while True:
        ok, f = cap.read()
        if not ok: break
        frames.append(f)
    cap.release()
    if len(frames) <= ev[7]: continue
    P = {}
    for i in range(ev[0], min(len(frames), ev[7] + 1)):
        img = cv2.resize(frames[i], (320, 320))
        ts += 33
        out_ = lm.detect_for_video(mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(img, cv2.COLOR_BGR2RGB)), ts)
        if out_.pose_landmarks:
            P[i] = [(q.x, q.y, q.visibility) for q in out_.pose_landmarks[0]]
    ts += 5000
    res.append(dict(id=r['id'], player=r['player'], club=r['club'], slow=r['slow'], ev=ev, P={str(k): v for k, v in P.items()}))
    if len(res) % 50 == 0: print(len(res), flush=True)
json.dump(res, open(out, 'w'))
print('done', len(res))
