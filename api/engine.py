"""Internal inference worker. Only server-signed requests reach the decoders."""
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import hashlib, hmac, json, os, sys, tempfile, threading, time, urllib.request

ROOT = Path(__file__).resolve().parents[1] / "vision"
sys.path.insert(0, str(ROOT))
LOCK = threading.Lock()
engine = None

def load_model(item):
    name, metadata = item
    folder = Path(tempfile.gettempdir()) / "mv-models"
    folder.mkdir(exist_ok=True)
    dest = folder / (name + ".onnx")
    if dest.exists() and hashlib.sha256(dest.read_bytes()).hexdigest() == metadata["sha"]:
        return
    with urllib.request.urlopen(metadata["url"], timeout=75) as response:
        blob = response.read(140_000_000)
    if hashlib.sha256(blob).hexdigest() != metadata["sha"]:
        raise RuntimeError("Model integrity error")
    with tempfile.NamedTemporaryFile(dir=folder,delete=False) as file:
        file.write(blob)
    os.replace(file.name,dest)

def rasterize(body):
    import base64
    import pypdfium2 as pdfium
    import cv2
    pages=[]
    size=0
    from contextlib import closing
    with closing(pdfium.PdfDocument(body)) as doc:
        if not 1 <= len(doc) <= 25:
            raise ValueError("Invalid page count")
        for page in doc:
            w,h=page.get_size()
            if min(w,h)<10 or max(w,h)>20000:
                raise ValueError("Invalid page size")
            bitmap=page.render(scale=min(3,1800/max(w,h)))
            try:
                ok,jpg=cv2.imencode(".jpg",bitmap.to_numpy(),[cv2.IMWRITE_JPEG_QUALITY,89])
                if not ok:
                    raise ValueError("Invalid page")
                size+=len(jpg)
                if size>3000000:
                    raise ValueError("Reduce PDF size")
                pages.append(base64.b64encode(jpg).decode())
            finally:
                bitmap.close()
                page.close()
    return {"pages":pages}

def run(data):
    global engine
    with LOCK:
        if engine is None:
            with ThreadPoolExecutor(max_workers=4) as pool:
                list(pool.map(load_model, json.loads((ROOT/"models.json").read_text()).items()))
            os.environ["MV_MODEL_DIR"] = str(Path(tempfile.gettempdir()) / "mv-models")
            import evaluate
            engine = evaluate
        return engine.evaluate(data)

class handler(BaseHTTPRequestHandler):
    def log_message(self,*args):
        pass
    def reply(self,status,value):
        payload=json.dumps(value).encode()
        self.send_response(status)
        self.send_header("Cache-Control","no-store")
        self.send_header("Content-Type","application/json")
        self.send_header("Content-Length",str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)
    def do_POST(self):
        key=os.getenv("BLOB_KEY","")
        stamp=self.headers.get("X-MV-Time","")
        size=int(self.headers.get("Content-Length","0"))
        if len(key)!=64 or not stamp.isdecimal() or len(stamp)!=10 or abs(time.time()-int(stamp))>120 or not 0<size<=4400000:
            return self.reply(403,{})
        body=self.rfile.read(size)
        expected=hmac.new(key.encode(),b"medverify-worker-v1:"+stamp.encode()+b":"+body,"sha256").hexdigest()
        if not hmac.compare_digest(expected,self.headers.get("X-MV-Signature","")):
            return self.reply(403,{})
        try:
            if body.startswith(b"%PDF-"):
                with LOCK:
                    result=rasterize(body)
            else:
                result=run(json.loads(body))
        except ValueError as err:
            result={"error":str(err)[:120]}
        except Exception as err:
            return self.reply(503,{"error":"Worker unavailable","reason":type(err).__name__,"code":getattr(err,"code",None)})
        return self.reply(200,result)
