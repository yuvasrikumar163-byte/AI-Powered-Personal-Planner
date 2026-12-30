"""Run from the addon directory: python -m unittest discover -s tests -p 'test_agent.py'"""
import os
import unittest
from unittest.mock import patch
from planner_agent import propose_schedule

BASE = {
    "date":"2027-01-04", "today":"2027-01-04", "history":[],
    "tasks":[{"ref":"T1","title":"Job applications","date":"2027-01-04","time":"08:00",
              "duration":120,"priority":"high","category":"Career","done":False,"fixed":False},
             {"ref":"T2","title":"Research meeting","date":"2027-01-04","time":"13:00",
              "duration":60,"priority":"high","category":"Work","done":False,"fixed":True}]
}

class AgentTests(unittest.TestCase):
    def ask(self, message):
        return propose_schedule({**BASE,"message":message})
    def test_add(self):
        a=self.ask("Add Study SQL today at 4 pm for 60 minutes")["actions"][0]
        self.assertEqual(a,{"op":"add","title":"Study SQL","date":"2027-01-04","time":"16:00","duration":60,"priority":"medium","category":"Other"})
    def test_batch(self):
        a=self.ask("Add Study SQL at 4 pm for 1 hour\nMove Job applications to tomorrow at 10 am\nComplete Research meeting")["actions"]
        self.assertEqual(len(a),3)
        self.assertEqual(a[1],{"op":"move","ref":"T1","date":"2027-01-05","time":"10:00"})
        self.assertEqual(a[2],{"op":"complete","ref":"T2"})
    def test_show(self):
        r=self.ask("Show schedule")
        self.assertIn("Research meeting",r["reply"])
        self.assertFalse(r["actions"])
    def test_invalid_time(self):
        r=self.ask("Add Study SQL at 25:00 for 60 minutes")
        self.assertFalse(r["actions"])
    def test_future_outside_window(self):
        with self.assertRaises(ValueError):
            self.ask("Add Study SQL on 2027-01-10 at 4 pm for 60 minutes")
    def test_unknown_task(self):
        self.assertFalse(self.ask("Cancel Task that does not exist")["actions"])
    def test_duplicate_changes(self):
        with self.assertRaises(ValueError):
            self.ask("Complete Job applications\nCancel Job applications")
    @patch.dict(os.environ,{"OLLAMA_MODEL":""})
    def test_no_model(self):
        self.assertFalse(self.ask("Balance my week around the research project")["actions"])
    @patch.dict(os.environ,{"OLLAMA_MODEL":"llama3.2"})
    @patch("planner_agent.llm_plan",return_value={"reply":"Proposed.","actions":[{"op":"move","ref":"T1","date":"2027-01-04","time":"10:00"}]})
    def test_mock_model(self,mock):
        self.assertEqual(self.ask("Push my career block later")["actions"][0]["time"],"10:00")
    @patch.dict(os.environ,{"OLLAMA_MODEL":"llama3.2"})
    @patch("planner_agent.llm_plan",return_value={"reply":"Proposed.","actions":[{"op":"skip","ref":"invented"}]})
    def test_invalid_model_output(self,mock):
        self.assertFalse(self.ask("Cancel everything")["actions"])

if __name__=="__main__":
    unittest.main()
