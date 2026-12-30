"""Run: python -m unittest discover -s tests -p 'api_test.py'"""
import importlib.util
import json
import os
from pathlib import Path
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer

spec=importlib.util.spec_from_file_location("planner_server",Path(__file__).resolve().parent.parent/"server.py")
server=importlib.util.module_from_spec(spec)
spec.loader.exec_module(server)

class ApiTest(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        server.DB=Path(self.temp.name)/"test.db"
        self.http=ThreadingHTTPServer(("127.0.0.1",0),server.Handler)
        self.url=f"http://127.0.0.1:{self.http.server_port}"
        self.thread=threading.Thread(target=self.http.serve_forever,daemon=True)
        self.thread.start()
    def tearDown(self):
        self.http.shutdown()
        self.http.server_close()
        self.thread.join()
        self.temp.cleanup()
    def call(self,path,data=None,headers=None):
        headers=headers or {}
        body=None
        if data is not None:
            body=json.dumps(data).encode()
            headers={"Content-Type":"application/json",**headers}
        req=urllib.request.Request(self.url+path,data=body,headers=headers)
        try:
            with urllib.request.urlopen(req) as r:
                return r.status,r.read()
        except urllib.error.HTTPError as e:
            return e.code,e.read()
    def test_static(self):
        code,body=self.call("/")
        self.assertEqual(code,200)
        self.assertIn(b"MyLife Planner",body)
        self.assertEqual(self.call("/style.css")[0],200)
        self.assertEqual(self.call("/app.js")[0],200)
        self.assertEqual(self.call("/agent.js")[0],200)
        self.assertEqual(self.call("/agent.css")[0],200)
    def test_save_and_persistence(self):
        code,body=self.call("/api/state")
        self.assertEqual(code,200)
        state=json.loads(body)
        self.assertEqual(state["revision"],0)
        state["state"]["settings"]["baseline"]=20
        state["state"]["tasks"].append({"id":"test","title":"Test task"})
        self.assertEqual(self.call("/api/state",state)[0],200)
        _,body=self.call("/api/state")
        received=json.loads(body)
        self.assertEqual(received["revision"],1)
        self.assertEqual(received["state"]["settings"]["baseline"],20)
        self.assertEqual(received["state"]["tasks"][0]["title"],"Test task")
        self.assertEqual(self.call("/api/state",state)[0],409)
        self.assertEqual(server.load(),received)
    def test_invalid_and_cross_origin(self):
        self.assertEqual(self.call("/api/state",{"state":{},"revision":0})[0],400)
        self.assertEqual(self.call("/api/state",{},{"Origin":"https://other.example"})[0],403)
    def test_agent_proposal_no_database_write(self):
        before=json.loads(self.call("/api/state")[1])
        self.assertEqual(before["state"]["settings"]["name"], "Planner User")
        request={"date":"2030-01-05","today":"2030-01-05","tasks":[],
                 "message":"Add Practice SQL at 4 pm for 60 minutes","history":[]}
        status,raw=self.call("/api/planner-agent",request)
        self.assertEqual(status,200)
        self.assertEqual(json.loads(raw)["actions"][0]["time"],"16:00")
        after=json.loads(self.call("/api/state")[1])
        self.assertEqual(before,after)

    def test_optional_ai_disabled(self):
        old=os.environ.pop("OLLAMA_MODEL",None)
        try:
            self.assertEqual(self.call("/api/assistant",{"context":"Test"})[0],503)
        finally:
            if old is not None:
                os.environ["OLLAMA_MODEL"]=old

if __name__=="__main__":
    unittest.main()
