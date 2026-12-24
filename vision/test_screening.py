from screening import flagged_poses
poses=["centre","left","right","eyes"]
assert not flagged_poses(poses,[.8]*8)
for i,p in enumerate(poses):
    for pair,expected in [([.48,.75],[]),([.99,.1],[p]),([.45,.49],[p]),([.1,.99],[p])]:
        scores=[.8]*8
        scores[2*i:2*i+2]=pair
        assert flagged_poses(poses,scores)==expected
for invalid in [[],[float("nan")]*8,[2]*8]:
    try: flagged_poses(poses,invalid)
    except ValueError: continue
    raise AssertionError("Invalid input accepted")
print("Paired screening tests passed")

from screening import reassess
live=[.9]*8
def unexpected(*args):
    raise AssertionError("Unnecessary model call")
assert reassess(poses,[.8]*8,live,unexpected)==[]
assert reassess(poses,[.1]*8,live,unexpected)==poses
assert reassess(poses,[.49]*8,[.4]+live[1:],unexpected)==poses
assert reassess(poses,[.49]*8,live,lambda i,s:.8)==[]
assert reassess(poses,[.49]*8,live,lambda i,s:.55 if i==5 and s==1.8 else .9)==["right"]
assert reassess(poses,[.26]*8,live,lambda i,s:.61)==poses
assert reassess(poses,[.1,.9]+[.48]*6,live,lambda i,s:.85)==["centre"]
for bad in [float("nan"),1.1,-1]:
    try: reassess(poses,[.49]*8,live,lambda i,s:bad)
    except ValueError: continue
    raise AssertionError("Invalid second pass accepted")
print("Automatic recheck tests passed")
