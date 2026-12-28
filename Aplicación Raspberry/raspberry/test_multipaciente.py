import unittest
from unittest.mock import patch
import raspberry_sensor as app
K='00000000-0000-4000-8000-000000000001'
P='00000000-0000-4000-8000-000000000002'
E='00000000-0000-4000-8000-000000000003'
S='00000000-0000-4000-8000-000000000004'
def row(**kw): return dict(dict(id=S,patient_id=P,exercise_id=E,status='en_progreso',kinesiologo_id=K),**kw)
class Client:
 user_id=K
 def __init__(self,rows):self.rows=rows;self.filters=None
 def select(self,table,fields,**filters):self.filters=filters;return self.rows
class Tests(unittest.TestCase):
 def test_scope(self):
  c=Client([row()]);self.assertEqual(app.discover_professional_session(c)['patient_id'],P)
  self.assertEqual(c.filters['kinesiologo_id'],'eq.'+K)
 def test_none(self):self.assertIsNone(app.discover_professional_session(Client([])))
 def test_ambiguous(self):
  with self.assertRaises(ValueError):app.discover_professional_session(Client([row(),row()]))
 def test_unauthorized(self):
  for r in [row(kinesiologo_id=P),row(status='completada'),row(patient_id='invalid')]:
   with self.assertRaises(ValueError):app.discover_professional_session(Client([r]))
 def test_account(self):
  app.authorize_multi_patient(Client([dict(id=K,role='kinesiologo',active=True)]))
  for role,active in [('paciente',True),('admin',True),('kinesiologo',False)]:
   with self.assertRaises(ValueError):app.authorize_multi_patient(Client([dict(id=K,role=role,active=active)]))
 def test_ambiguity_stops_capture(self):
  c=app.AutomaticCapture(Client([row(),row()]),None,None,'fake',9600,1,3,auto_switch=True)
  with patch.object(c,'detach') as detach:
   with self.assertRaises(ValueError):c.step()
   detach.assert_called_once()
 def test_change_stops_old_before_new(self):
  c=app.AutomaticCapture(Client([row()]),None,None,'fake',9600,1,3,auto_switch=True)
  c.capture=type('Capture',(),{'session_id':P})()
  events=[]
  def detach():events.append('detach');c.capture=None
  def inspect(e):events.append('inspect');return dict(name='VR',uses_sensor=False)
  with patch.object(c,'detach',side_effect=detach),patch.object(c,'_get_exercise_info',side_effect=inspect):c.poll()
  self.assertEqual(events[:2],['detach','inspect'])
if __name__=='__main__':unittest.main()
