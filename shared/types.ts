import rawSchema from './schema.json';
export const schema: Record<string, {label:string; repeatable:boolean; fields:Record<string,string>}> = rawSchema;
export interface Source { type: 'resume'|'manual'|'deleted'; page?: number|null; page_end?:number; parts?:Array<{page:number;excerpt:string}>; excerpt: string; resume_id?: string }
export interface ProfileField {
  id:string; category:string; key:string; label:string; group_id:string; value:string;
  status:'confirmed'|'unconfirmed'|'conflict'; version:number; source:Source;
  scope:string; valid_until:string|null; conflict_with?:string; updated_at:string;
}
export interface ParseAnalysis {parser_version:string;characters:number;categories:Array<{category:string;label:string;fields:number;records:number|null;detected:boolean}>;warnings:string[];notice:string}
export interface ResumeFile {analysis?:ParseAnalysis;id:string; filename:string; mime:string; size:number; page_count:number; parser:string; created_at:string; pages?:string[]}
export interface User {id:string; name:string; email:string; created_at:string}
export interface FillOutcome {id:string; label:string; field_id?:string; field_version?:number; outcome:'filled'|'failed'|'skipped'; written_value:string; message:string}
export interface ApplicationRecord {id:string; company:string; position:string; url:string; status:string; resume_id:string|null; created_at:string; duration_ms:number; entries: Array<FillOutcome & {snapshot?:ProfileField}>}
export interface FormControl {
  id:string; label:string; kind:'input'|'textarea'|'select'|'combobox'|'file'|'radio'|'checkbox'|'contenteditable';
  date_part?:'year'|'month'|'day'; driver?:'moka-select'|'aria-select'|'ant-select'|'el-select'; hints?:string[]; context?:string;
  input_type:string; required:boolean; current_value:string; category?:string; group_index?:number;
  group_explicit?:boolean; options?:Array<{label:string;value:string}>; max_length?:number;
}
export interface PageScan {scan_id:string; url:string; title:string; company:string; adapter:string; controls:FormControl[]; notices:string[]; repeat_sections?:Array<{category:string;current_count:number;label:string}>}
export type PlanState = 'ready'|'missing'|'review'|'conflict'|'unsupported'|'existing'|'ambiguous'|'expired'|'out_of_scope';
export interface PlanEntry {control:FormControl; field?:ProfileField; value?:string; state:PlanState; reason:string}
