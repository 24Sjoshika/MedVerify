"""Local CPU inference. Only coarse check outcomes leave this process."""
from screening import reassess
from motion import missed, held, eye_feedback
import base64
import hashlib
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / "runtime"))
import cv2
import numpy as np
import onnxruntime as ort

cv2.setNumThreads(2)
import os
MODELS = Path(os.environ.get("MV_MODEL_DIR", ROOT / "models"))
for key, meta in json.loads((ROOT / "models.json").read_text()).items():
    if hashlib.sha256((MODELS / (key + ".onnx")).read_bytes()).hexdigest() != meta["sha"]:
        raise RuntimeError("Model integrity error")
detector = cv2.FaceDetectorYN.create(str(MODELS/"detect.onnx"), "", (640,480), 0.78)
encoder = cv2.FaceRecognizerSF.create(str(MODELS/"recognize.onnx"), "")
opts = ort.SessionOptions()
opts.intra_op_num_threads = 2
opts.inter_op_num_threads = 1
def model(name):
    return ort.InferenceSession(str(MODELS/(name+".onnx")),opts,providers=["CPUExecutionProvider"])

spoof, synthetic = model("spoof"), model("synthetic")

def probabilities(net, pixels):
    x = np.ascontiguousarray(pixels.transpose(2,0,1)[None], dtype=np.float32)
    logits = net.run(None, {net.get_inputs()[0].name:x})[0][0]
    if logits.shape != (3,) or not np.isfinite(logits).all():
        raise ValueError("Invalid classifier output")
    scores = np.exp(logits-logits.max())
    return scores/scores.sum()

def crop(frame, face, scale):
    x,y,w,h = face[:4]
    height,width = frame.shape[:2]
    ratio = min(scale, width/w, height/h)
    cw,ch = int(w*ratio),int(h*ratio)
    left = max(0,min(width-cw,int(x+(w-cw)/2)))
    top = max(0,min(height-ch,int(y+(h-ch)/2)))
    return frame[top:top+ch,left:left+cw]

def signals(frame, face):
    # Upstream Silent-Face OpenCV transform passes unscaled BGR float input.
    patch = cv2.resize(crop(frame,face,2.7),(80,80))
    live = probabilities(spoof,patch)[1]
    return float(live),real_score(frame,face,1.45)

def real_score(frame,face,scale):
    # Preserve face proportions and surrounding context for the RGB classifier.
    x,y,w,h=face[:4]
    height,width=frame.shape[:2]
    side=min(width,height,round(max(w,h)*scale))
    left=max(0,min(width-side,round(x+w/2-side/2)))
    top=max(0,min(height-side,round(y+h/2-side/2)))
    rgb=cv2.resize(frame[top:top+side,left:left+side],(224,224),
                   interpolation=cv2.INTER_AREA if side>224 else cv2.INTER_LINEAR)[:,:,::-1]
    real = probabilities(synthetic,rgb.astype(np.float32)/127.5-1)[2]
    return float(real)

def quality_feedback(gray):
    # Reject only severely clipped frames before storing a pose.
    if np.mean(gray<10)>.45:
        return "Too much of the face is in shadow. Move the light in front of you and retry this view."
    if np.mean(gray>245)>.45:
        return "Strong glare hides facial detail. Move away from direct light and retry this view."
    return None

def features(frame, source):
    h,w = frame.shape[:2]
    detector.setInputSize((w,h))
    faces = detector.detect(frame)[1]
    if faces is None:
        raise ValueError(source+": no face detected. Center your full face and face the light.")
    if len(faces)!=1:
        raise ValueError(source+": multiple faces detected. Only one person should be visible.")
    face = faces[0]
    if min(face[2:4])<72:
        raise ValueError(source+": face too small. Use a closer view.")
    aligned = encoder.alignCrop(frame,face)
    if source=="Pose" or source.startswith("Camera frame"):
        issue=quality_feedback(cv2.cvtColor(aligned,cv2.COLOR_BGR2GRAY))
        if issue:
            raise ValueError(issue)
    if cv2.Laplacian(aligned,cv2.CV_64F).var()<15:
        raise ValueError(source+": image too soft. Improve lighting and focus.")
    vec = encoder.feature(aligned).copy()
    if not np.isfinite(vec).all():
        raise ValueError("Invalid face features.")
    left,right,nose = face[4:10].reshape(3,2)
    eyes = right-left
    yaw = float(np.dot(nose-(left+right)/2,eyes)/max(1,np.dot(eyes,eyes)))
    return vec,yaw,float(face[2]/w),face

def decode(token):
    b = np.frombuffer(base64.b64decode(token,validate=True),dtype=np.uint8)
    im = cv2.imdecode(b,cv2.IMREAD_COLOR)
    if im is None:
        raise ValueError("Could not read the image.")
    if max(im.shape[:2]) > 640:
        scale=640/max(im.shape[:2])
        im=cv2.resize(im,None,fx=scale,fy=scale,interpolation=cv2.INTER_AREA)
    return im

def evaluate(data):
    if data.get("operation") in ("guideFace","guideEyes"):
        frame=decode(data["reference"])
        ref,yaw,_,box=features(frame,"Pose")
        h,w=frame.shape[:2]
        x,y,bw,bh=box[:4]
        unit=min(w,h)
        if abs(yaw)>.14:
            raise ValueError("Look straight into the camera.")
        if bw<.34*unit or bh<.47*unit:
            raise ValueError("Move closer until your face fills the oval.")
        if bw>.59*unit or bh>.79*unit:
            raise ValueError("Move back slightly so your forehead and chin fit.")
        if abs(x+bw/2-w/2)>.075*unit or abs(y+bh/2-h/2)>.085*unit:
            raise ValueError("Centre your face inside the oval.")
        if data["operation"]=="guideFace":
            return {"referenceReady":True}
        eye=decode(data["frames"][0])
        if np.array_equal(frame,eye):
            raise ValueError("Take a new eye capture. The camera frame did not change.")
        vec,angle,_,face=features(eye,"Pose")
        if abs(angle)>.14:
            raise ValueError("Face the camera directly for the eye capture.")
        points=face[4:8].reshape(2,2)
        issue=eye_feedback(points,eye.shape[1],eye.shape[0])
        if issue:
            raise ValueError(issue)
        if encoder.match(ref,vec,cv2.FaceRecognizerSF_FR_COSINE)<.363:
            raise ValueError("The two views did not match. Try again in steady lighting.")
        return {"referenceReady":True}
    if data.get("operation") == "reference":
        features(decode(data["reference"]), "Selfie")
        return {"referenceReady": True}
    if data.get("operation") == "issuer":
        ref = features(decode(data["reference"]), "Selfie")[0]
        photo = features(decode(data["frames"][0]), "Issuer portrait")[0]
        score = encoder.match(ref, photo, cv2.FaceRecognizerSF_FR_COSINE)
        return {"issuerMatch": bool(score >= 0.363)}
    poses = data["poses"]
    frames = [decode(v) for v in data["frames"]]
    if data.get("operation")=="pose":
        if len(poses)!=1 or len(frames)!=(2 if poses[0]=="centre" else 4):
            raise ValueError("Capture two frames for this pose.")
        if np.array_equal(frames[-2],frames[-1]):
            raise ValueError("Video appears frozen. Check your camera and retry.")
        samples=[features(im,"Pose") for im in frames]
        pose=poses[0]
        for im,(_,_,_,box) in zip(frames[-2:],samples[-2:]):
            h,w=im.shape[:2]
            if pose=="eyes":
                message=eye_feedback(box[4:8].reshape(2,2),w,h)
                if message:
                    raise ValueError(message)
                continue
            x,y,bw,bh=box[:4]
            if x<0 or y<0 or x+bw>w or y+bh>h or abs((x+bw/2)/w-.5)>.16 or abs((y+bh/2)/h-.5)>.19:
                raise ValueError("Centre your whole face in the guide, including your chin.")
        ref=features(decode(data["reference"]),"Selfie")[0]
        if any(encoder.match(samples[0][0],c[0],cv2.FaceRecognizerSF_FR_COSINE)<.363 for c in samples[-2:]):
            raise ValueError("Face changed or turned too far. Keep both eyes visible.")
        if len(frames)==2 and any(encoder.match(ref,c[0],cv2.FaceRecognizerSF_FR_COSINE)<.363 for c in samples):
            raise ValueError("Selfie comparison failed. Check lighting and your saved photo.")
        measurements=[c[1:3] for c in samples]
        if pose!="eyes" and not held(pose,measurements[:2],measurements[-2:]):
            raise ValueError({"centre":"Keep your face centred and look straight ahead.","left":"Turn your nose toward the left edge of the preview and hold.","right":"Turn your nose toward the right edge of the preview and hold."}[pose])
        h,w=frames[-1].shape[:2]
        eyes=samples[-1][3][4:8].reshape(2,2)
        cx,cy=eyes.mean(axis=0)
        span=float(np.linalg.norm(eyes[0]-eyes[1]))
        return {"accepted":True,"eyeBox":[float(cx/w),float(cy/h),span/w,span/h]}
    if len(poses)!=4 or len(frames)!=8:
        raise ValueError("Incomplete capture.")
    if len({hashlib.sha256(a.tobytes()).digest() for a in frames})!=len(frames):
        raise ValueError("Repeated frame. Record a fresh sequence.")
    ref = features(decode(data["reference"]), "Reference photo")[0]
    captures = [features(im,"Camera frame "+str(i+1)) for i,im in enumerate(frames)]
    missing = missed(poses,[(c[1],c[2]) for c in captures])
    if any(eye_feedback(c[3][4:8].reshape(2,2),im.shape[1],im.shape[0])
           for im,c in zip(frames[-2:],captures[-2:])):
        missing.append("eyes")
    # Mirrored preview: applicant's left maps to positive camera x.
    def similar(a,b):
        return encoder.match(a,b,cv2.FaceRecognizerSF_FR_COSINE)>=0.363
    consistent = all(similar(captures[0][0],c[0]) for c in captures[1:])
    matched = all(similar(ref,captures[i][0]) for i in (0,1,6,7))
    scores = [signals(frames[i],captures[i][3]) for i in range(len(frames))]
    flagged=reassess(poses,[s[1] for s in scores],[s[0] for s in scores],
                     lambda i,scale: real_score(frames[i],captures[i][3],scale))
    return {"movement":not missing,"missing":missing,"sameFace":consistent,"reference":matched,
            "presentation":all(scores[i][0]>=0.5 for i in (0,3,5,7)),
            "synthetic":not flagged, "flagged":flagged}

if __name__=="__main__":
    if "--test" in sys.argv:
        assert quality_feedback(np.zeros((112,112))) and quality_feedback(np.full((112,112),255))
        assert quality_feedback(np.full((112,112),120)) is None
        blank=np.zeros((480,640,3),np.uint8)
        assert detector.detect(blank)[1] is None
        assert encoder.feature(blank[:112,:112]).size==128
        assert len(signals(blank,np.array([160,120,160,200])))==2
        print("All four CPU models loaded. Blank frame rejected.")
    else:
        try:
            print(json.dumps(evaluate(json.load(sys.stdin))))
        except ValueError as err:
            print(json.dumps({"error":str(err)[:120]}))

