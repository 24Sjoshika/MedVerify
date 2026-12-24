"""Experimental paired-frame screening. Never use as clinical authorization."""
def flagged_poses(poses, scores):
    if len(poses)!=4 or len(scores)!=2*len(poses) or not all(0<=s<=1 for s in scores):
        raise ValueError("Incomplete image screening.")
    flagged=[]
    for i,pose in enumerate(poses):
        a,b=scores[2*i:2*i+2]
        # A strong warning still blocks, even with one highly positive neighbour.
        if min(a,b)<.25 or (a+b)/2<.5:
            flagged.append(pose)
    return flagged


def reassess(poses, scores, live, rescore):
    """Resolve only borderline pairs with corroborating crops and replay checks."""
    flagged = flagged_poses(poses, scores)
    if len(live)!=8 or not all(0<=s<=1 for s in live):
        raise ValueError("Invalid replay screening.")
    if not flagged or min(live)<.5:
        return flagged
    unresolved=[]
    for pose in flagged:
        start=poses.index(pose)*2
        pair=scores[start:start+2]
        if min(pair)<.25:
            unresolved.append(pose)
            continue
        extra=[rescore(i,scale) for i in (start,start+1) for scale in (1.15,1.8)]
        if not all(0<=s<=1 for s in extra):
            raise ValueError("Invalid additional image score.")
        # Both alternate crops must agree for each frame, including the original in its mean.
        if min(extra)<.60 or any(pair[j]+sum(extra[2*j:2*j+2])<1.5 for j in range(2)):
            unresolved.append(pose)
    return unresolved
