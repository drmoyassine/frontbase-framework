"""No weights, network or hidden text needed for the Q.5 protocol checks."""
import json
from io import BytesIO
import unittest
from unittest.mock import patch
from extended import stream, WINDOWS, digest, repeated
from matrix import arm
from q5audit import nested

def frame(content,finish=None,timings=None):
    packet={'choices':[{'delta':content,'finish_reason':finish}]}
    if timings:packet['timings']=timings
    return b'data: '+json.dumps(packet).encode()+b'\n\n'

def fake(frames,force=-1):
    def req(path,body,consume):
        assert path=='/v1/chat/completions' and body['stream']
        assert not body['cache_prompt'] and body['chat_template_kwargs']['enable_thinking']
        assert body['reasoning_budget_tokens']==force
        return consume(BytesIO(b''.join(frames)+b'data: [DONE]\n\n'))
    return stream(req,'synthetic',2048,.6,force)

class Q5(unittest.TestCase):
    def test_end(self):
        t={'predicted_n':871,'prompt_n':12,'cache_n':0,'prompt_ms':25}
        r=fake([frame({}),frame({'reasoning_content':'transient-only'}),frame({'content':'7'}),frame({},'stop',t)],512)
        self.assertNotIn('transient-only',json.dumps(r))
        self.assertEqual(r['answer'],'7')
        self.assertEqual(r['tokens'],871)
        self.assertEqual(r['reason_deltas'],1)
        self.assertEqual(r['deltas'],2)

    def test_length(self):
        t={'predicted_n':2048,'prompt_n':12,'cache_n':0,'prompt_ms':25}
        r=fake([frame({'reasoning_content':'example'}),frame({'content':'7'}),frame({},'length',t)])
        self.assertFalse(r['answer'])
        self.assertEqual(r['stop'],'length')

    def test_repeat(self):
        self.assertFalse(repeated('ok'*90))
        self.assertTrue(repeated('123456789'*80))
        self.assertFalse(repeated(''.join(map(str,range(750)))))
        r=fake([frame({'reasoning_content':'123456789'*2})]*50)
        self.assertEqual(r['stop'],'cycle')
        self.assertIsNone(r['tokens'])
        self.assertFalse(r['answer'])

    def test_nested(self):
        for ctx,caps in WINDOWS.items():
            for cap in caps:
                row=dict(ctx=ctx,arm='sample',stop='stop',ok=True,tokens=cap)
                self.assertEqual(nested(row),tuple(allowed>=cap for allowed in caps))
                for why in ['cycle','length','time']:
                    self.assertFalse(any(nested(dict(row,stop=why,ok=False))))
            self.assertLess(caps[-1],ctx)
        self.assertEqual(max(WINDOWS),65536)

    def test_censor(self):
        old=[dict(model='stock',id='c06',ctx=ctx,arm='sample',stop='time') for ctx in (8192,16384)]
        with patch('matrix.rows',return_value=old):
            self.assertEqual(arm('stock',16384,['c06']),['c06'])
            self.assertEqual(arm('horizon',32768,['c06']),['c06'])
            self.assertEqual(arm('stock',32768,['c06','c00']),['c00'])

    def test_tamper(self):
        self.assertNotEqual(digest(['row','A']),digest(['row','B']))
        t={'predicted_n':9,'prompt_n':12,'cache_n':1,'prompt_ms':25}
        with self.assertRaises(AssertionError):
            fake([frame({'reasoning_content':'example'}),frame({'content':'7'}),frame({},'stop',t)])

if __name__=='__main__':unittest.main()
