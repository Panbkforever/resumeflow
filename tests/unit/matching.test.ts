import {describe,it,expect} from 'vitest';
import {makePlan,resolveSemantic} from '../../shared/matching';
import type {FormControl,ProfileField} from '../../shared/types';
const control=(more:Partial<FormControl>={}):FormControl=>({id:'1',label:'姓名',kind:'input',input_type:'text',required:true,current_value:'',...more});
const field=(more:Partial<ProfileField>={}):ProfileField=>({id:'f1',category:'basic',key:'full_name',label:'姓名',group_id:'default',value:'林知远',status:'confirmed',version:1,source:{type:'manual',excerpt:'用户填写'},scope:'',valid_until:null,updated_at:'2026-01-01',...more});
describe('fact-only filling plan',()=>{
  it('fills a uniquely confirmed fact',()=>{expect(makePlan([control()],[field()])[0]).toMatchObject({state:'ready',value:'林知远'});});
  it('never derives age from education or birth year',()=>{expect(makePlan([control({label:'年龄'})],[field({key:'birth_date',value:'2000'})])[0].state).toBe('missing');});
  it('preserves nonempty user content',()=>{expect(makePlan([control({current_value:'手动输入'})],[field()])[0].state).toBe('existing');});
  it('blocks unconfirmed candidates',()=>{expect(makePlan([control()],[field({status:'unconfirmed'})])[0].state).toBe('review');});
  it('blocks even a confirmed original when a conflict exists',()=>{expect(makePlan([control()],[field(),field({id:'f2',status:'conflict',conflict_with:'f1'})])[0].state).toBe('conflict');});
  it('requires sufficient precision for date controls',()=>{expect(makePlan([control({label:'出生日期',input_type:'date'})],[field({key:'birth_date',value:'2000.06'})])[0].state).toBe('review');});
  it('formats explicit dates without inventing the day',()=>{expect(makePlan([control({label:'出生日期',input_type:'date'})],[field({key:'birth_date',value:'2000年6月8日'})])[0].value).toBe('2000-06-08');});
  it('rejects invalid dates',()=>{expect(makePlan([control({label:'出生日期',input_type:'date'})],[field({key:'birth_date',value:'2000-02-31'})])[0].state).toBe('review');});
  it('maps native options by unique label',()=>{expect(makePlan([control({label:'学历',kind:'select',options:[{label:'本科',value:'bachelor'}]})],[field({category:'education',key:'degree',group_id:'g1',value:'本科'})])[0].value).toBe('bachelor');});
  it('blocks ambiguous native options',()=>{expect(makePlan([control({label:'学历',kind:'select',options:[{label:'本科',value:'1'},{label:'本科',value:'2'}]})],[field({category:'education',key:'degree',group_id:'g1',value:'本科'})])[0].state).toBe('review');});
  it('requires explicit group context for multiple records',()=>{const fs=[field({id:'a',category:'education',key:'school',group_id:'g1',value:'A大学'}),field({id:'b',category:'education',key:'school',group_id:'g2',value:'B大学'})];expect(makePlan([control({label:'学校名称'})],fs)[0].state).toBe('ambiguous');expect(makePlan([control({label:'学校名称',category:'education',group_explicit:true,group_index:1})],fs)[0].value).toBe('B大学');});
  it('does not fill dates without section context',()=>{expect(resolveSemantic(control({label:'开始时间'}))).toBeUndefined();expect(resolveSemantic(control({label:'开始时间',category:'education'}))).toBe('education.start_date');});
  it('does not silently reinterpret a custom selector as text',()=>{expect(makePlan([control({kind:'combobox'})],[field()])[0].state).toBe('unsupported');});
  it('blocks expired and company-specific answers on other pages',()=>{expect(makePlan([control()],[field({valid_until:'2020-01-01'})])[0].state).toBe('expired');expect(makePlan([control()],[field({scope:'鹰角网络'})],'别的公司')[0].state).toBe('out_of_scope');});
  it('does not trim text into a misleading shorter answer',()=>{expect(makePlan([control({max_length:2})],[field()])[0].state).toBe('review');});
  it('does not reuse an unscoped motivation answer',()=>{expect(makePlan([control({label:'应聘动机'})],[field({category:'answers',key:'motivation',value:'希望加入这家公司'})])[0].state).toBe('review');});
  it('explicit mapping is still subject to confirmation and scope checks',()=>{expect(makePlan([control({label:'自定义问题'})],[field({status:'unconfirmed'})],'',{'1':'f1'})[0].state).toBe('review');});
});

it('maps Moka location but excludes referees even if an input hint says name',()=>{
  expect(resolveSemantic(control({label:'所在地'}))).toBe('basic.city');
  expect(resolveSemantic(control({label:'外部推荐人姓名',hints:['name']}))).toBeUndefined();
});
it('uses an explicitly supported dropdown driver but never bypasses confirmation',()=>{
  const c=control({label:'性别',kind:'combobox',driver:'moka-select'});
  expect(makePlan([c],[field({key:'gender',value:'男'})])[0].state).toBe('ready');
  expect(makePlan([c],[field({key:'gender',value:'男',status:'unconfirmed'})])[0].state).toBe('review');
});
it('chooses recent employer from confirmed numeric dates, not array order',()=>{
  const fs=[field({id:'a',category:'experience',key:'company',group_id:'g1',value:'甲公司'}),field({id:'b',category:'experience',key:'end_date',group_id:'g1',value:'2025.9'}),field({id:'c',category:'experience',key:'company',group_id:'g2',value:'乙公司'}),field({id:'d',category:'experience',key:'end_date',group_id:'g2',value:'2025.10'})];
  expect(makePlan([control({label:'最近公司'})],fs)[0].value).toBe('乙公司');
  expect(makePlan([control({label:'最近公司'})],fs.map(f=>f.id==='d'?{...f,status:'unconfirmed'}:f))[0].state).toBe('ambiguous');
});
it('splits date parts only to the precision present in the source',()=>{
  const f=field({category:'education',key:'start_date',value:'2025.09'});
  expect(makePlan([control({label:'开始时间',category:'education',kind:'combobox',driver:'moka-select',date_part:'month'})],[f])[0].value).toBe('9');
  expect(makePlan([control({label:'开始时间',category:'education',kind:'combobox',driver:'moka-select',date_part:'day'})],[f])[0].state).toBe('review');
});
