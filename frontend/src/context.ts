import {createContext,useContext} from 'react';
import type {ApplicationRecord,ProfileField,ResumeFile,User} from '../../shared/types';
export type View='dashboard'|'profile'|'resumes'|'applications'|'extension'|'settings';
export interface AppContextValue {user:User;fields:ProfileField[];resumes:ResumeFile[];applications:ApplicationRecord[];refresh:()=>Promise<void>;toast:(message:string,error?:boolean)=>void;confirm:(title:string,description:string)=>Promise<boolean>;navigate:(view:View,category?:string)=>void;category:string;openUpload:()=>void;logout:()=>void;signout:()=>Promise<void>;}
export const AppContext=createContext<AppContextValue>(null!);
export const useApp=()=>useContext(AppContext);
