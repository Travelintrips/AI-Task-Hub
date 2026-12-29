CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE SCHEMA ai_task_bridge;
CREATE TABLE public.ai_tasks(id integer PRIMARY KEY,company_id text NOT NULL,task_number text,title text,status text);
CREATE TABLE public.ai_execution_jobs(id serial PRIMARY KEY,task_id integer NOT NULL REFERENCES public.ai_tasks(id),company_id text NOT NULL);
INSERT INTO public.ai_tasks VALUES
 (195,'default','WA-2612-4116','[INTERNAL-E2E] UJI-10-E2E-20261220 (CST-DEV / HOLD)','new_inquiry'),
 (196,'default','FIXTURE-OTHER','Unrelated synthetic task','new_inquiry');
