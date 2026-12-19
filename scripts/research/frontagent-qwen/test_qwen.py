"""Unit and regression checks, no model required."""
import unittest
import json
from engine import chat
from trial import grade, config
from depth import probe, clean
from adapt import signature, options

class QwenScreen(unittest.TestCase):
    def scored(self,text,stop='stop',group='one',expected='51',key='dev'):
        return grade(dict(id=key,group=group,expected=expected),dict(stop=stop,answer=text))

    def test_scoring(self):
        self.assertEqual(self.scored('51.'),(True,True))
        self.assertEqual(self.scored('34 + 17 = 51'),(False,True))
        self.assertEqual(self.scored('51 = 45'),(False,False))
        self.assertEqual(self.scored('51','length'),(False,False))
        self.assertEqual(self.scored('The radius is 51'),(False,False))
        self.assertEqual(self.scored('UNKNOWN',group='missing',expected='UNKNOWN'),(True,True))
        self.assertEqual(self.scored('The answer is unknown',group='missing',expected='UNKNOWN'),(False,False))
        self.assertEqual(self.scored('old',group='record',expected='new'),(False,False))
        self.assertEqual(self.scored('3\n51',group='record'),(False,False))

    def test_box(self):
        self.assertTrue(self.scored(r'\boxed{13} or \boxed{51}',key='math5003')[0])
        self.assertFalse(self.scored(r'\boxed{51} or \boxed{13}',key='gsm8k2')[0])
        self.assertFalse(self.scored('51',key='math5003')[0])
        self.assertFalse(self.scored(r'\boxed{51}',stop='length',key='gsm8k2')[0])

    def test_context(self):
        for i in range(4):
            item=probe(96,i)
            self.assertNotEqual(item['retired'],item['expected'])
            self.assertTrue(grade(item,dict(answer=item['expected'],stop='stop'))[0])
            self.assertFalse(grade(item,dict(answer=item['retired'],stop='stop'))[0])
            self.assertEqual(item['prompt'].count(item['retired']),1)
            self.assertEqual(item['prompt'].count(item['expected']),1)
            self.assertNotIn(item['retired'],clean(96,i)['prompt'])
            self.assertEqual(item['expected'],probe(1024,i)['expected'])

    def test_reasoning_is_transient(self):
        def reply(_,body):
            self.assertFalse(body['cache_prompt'])
            self.assertTrue(body['chat_template_kwargs']['enable_thinking'])
            self.assertEqual(body['reasoning_budget_tokens'],32)
            return {'choices':[{'message':{'reasoning_content':'do-not-save','content':'51'},'finish_reason':'stop'}],
                'timings':{'predicted_n':7,'prompt_n':15,'cache_n':3,'prompt_ms':5,'predicted_ms':10}}
        out=chat(reply,'synthetic',True,32,96)
        self.assertNotIn('do-not-save',json.dumps(out))
        self.assertEqual(out['prompt'],18)
        self.assertTrue(out['thought'])
        self.assertEqual(out['answer'],'51')

    def test_settings(self):
        self.assertEqual(config('force'),(True,32,96,0))
        self.assertEqual(config('p50'),(True,-1,160,.6))
        self.assertEqual(options('syntax','missing'),options('syntax','one'))
        self.assertEqual(options('syntax','missing'),options('syntax','two'))
        item=dict(id='q',source='a',group='missing',prompt='unseen fact')
        key=signature('syntax',item,'stock',4096)
        for changed in [dict(source='b'),dict(prompt='changed')]:
            self.assertNotEqual(key,signature('syntax',item|changed,'stock',4096))
        self.assertNotEqual(key,signature('syntax',item,'stock',8192))
        self.assertNotEqual(key,signature('syntax',item,'p50',4096))

if __name__=='__main__':unittest.main()
