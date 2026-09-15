-- Preserve existing HR identities and access while renaming the administrative role.
alter type public.app_role rename value 'HR' to 'SUPER_ADMIN';
alter type public.app_role add value 'HR_MANAGER';
alter type public.app_role add value 'HIRING_MANAGER';
alter type public.app_role add value 'INTERVIEWER';
