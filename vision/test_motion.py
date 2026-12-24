from motion import missed, eye_feedback
from itertools import permutations
examples={"eyes":(0,.42),"centre":(0,.32),"left":(.22,.32),"right":(-.22,.32)}
for order in permutations(["left","right"]):
    plan=["centre",*order,"eyes"]
    frames=[examples[p] for p in plan for _ in range(2)]
    assert missed(plan,[(0,.32)]*8)==list(order)
    assert not missed(plan,frames)
    for i in range(2,6):
        altered=frames.copy()
        altered[i]=examples["centre"]
        assert plan[i//2] in missed(plan,altered)
    assert missed(plan,frames[:2]+frames[4:6]+frames[2:4]+frames[6:])
    assert not missed(plan,frames[:6]+[examples["centre"]]*2)
print("Both orders: stationary, partial, wrong order and wrong movements rejected. Held sequences accepted.")

for w,h in [(640,480),(480,640),(1280,720),(640,640)]:
    u=min(w,h)
    def eyes(gap=.23,dy=0,dx=0,tilt=0):
        return [(w/2+u*(dx+i*gap),h*.44+u*(dy+i*tilt)) for i in (-.5,.5)]
    assert not eye_feedback(eyes(),w,h)
    for bad in [eyes(.1),eyes(.4),eyes(dy=.1),eyes(dx=.12),eyes(tilt=.12)]:
        assert eye_feedback(bad,w,h)
print("Eye alignment passed at all four aspect ratios.")
