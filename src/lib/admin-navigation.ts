import schemas from './admin-schemas.json';
export type AdminField={key:string;label:string;type:string;default:string|number|boolean;min?:number;max?:number;options?:string[]};
export type AdminSchema={kind:string;title:string;path:string;description:string;singleton?:boolean;fields:AdminField[]};
export const formSchemas=schemas as AdminSchema[];
export const adminNavigation=[
 {title:'',links:[['Dashboard','/admin'],['Staff Accounts','/admin/users']]},
 {title:'Recruitment Setup',links:[['Departments','/admin/departments'],['Workflow Templates','/admin/workflows'],['Interview Templates','/admin/interview-templates']]},
 {title:'Security',links:[['Audit History','/admin/audit-logs']]},
] as const;
