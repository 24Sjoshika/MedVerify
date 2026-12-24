import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).parent/"runtime"))
import numpy as np
from gesture import regional_change
base=np.full((112,112),110,dtype=np.uint8)
for gesture in ("blink","smile"):
    moved=base.copy()
    if gesture=="blink":
        moved[46:56,25:87]+=25
    else:
        moved[80:102,36:77]+=25
    assert regional_change([base,moved,base],gesture)
    assert not regional_change([base,moved,moved],gesture)
    assert not regional_change([base,base,base],gesture)
    assert not regional_change([base,base+24,base],gesture)
    assert not regional_change([base,moved,base],"smile" if gesture=="blink" else "blink")
print("Gesture signal checks passed.")

from gesture import gesture_sequence
blink=base.copy()
blink[46:56,25:87]+=25
smile=base.copy()
smile[80:102,36:77]+=25
for start in range(1,4):
    frames=[base]*6
    frames[start:start+2]=[smile,smile]
    assert gesture_sequence(frames,"smile")
    assert not gesture_sequence(frames,"blink")
for i in range(1,5):
    frames=[base]*6
    frames[i]=blink
    assert gesture_sequence(frames,"blink")
    assert not gesture_sequence(frames,"smile")
for kind in ("blink","smile"):
    assert not gesture_sequence([base]*6,kind)
    assert not gesture_sequence([base]+[base+30]*4+[base],kind)
    assert not gesture_sequence([base,smile,base],kind)
assert not gesture_sequence([base,base,smile,base,base,base],"smile")
assert not gesture_sequence([base]+[smile]*5,"smile")
print("Early and late gesture windows passed. Stationary, wrong and incomplete cues rejected.")

from gesture import tilt_feedback
assert not tilt_feedback([1,4,16,17,15,2])
assert not tilt_feedback([-1,-16,-17,-15,-16,1])
for seq in [[0]*6,[15]*6,[0,0,17,0,0,0],[0,15,-15,15,-15,0],[0,15,16,18,16,19],[0,0,float("nan"),0,0,0]]:
    assert tilt_feedback(seq)
print("Tilt checks passed for both directions, neutral return and stationary rejection.")
