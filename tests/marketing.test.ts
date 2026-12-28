import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import {
  completionChange,
  marketingRoute,
  marketingDueDate,
  marketingDueLabel,
  type MarketingTask,
} from "../src/marketing-domain.ts";
const lab = "11111111-1111-1111-1111-111111111111",
  dev = "22222222-2222-2222-2222-222222222222",
  editor = "33333333-3333-3333-3333-333333333333",
  outsider = "44444444-4444-4444-4444-444444444444";
test("deadline accepts calendar and Russian manual dates and rejects impossible dates", () => {
  assert.equal(marketingDueDate("2027-01-15"), "2027-01-15");
  assert.equal(marketingDueDate("15.01.2027"), "2027-01-15");
  assert.equal(marketingDueDate("15 01 27"), "2027-01-15");
  assert.equal(marketingDueDate("29.02.2028"), "2028-02-29");
  assert.equal(marketingDueLabel("2027-01-15"), "15.01.2027");
  assert.equal(marketingDueDate(""), null);
  assert.equal(marketingDueDate("2027-01", "2027-01"), "2027-01");
  assert.throws(() => marketingDueDate("2027-02", "2027-01"), /ДД.ММ.ГГГГ/);
  for (const date of ["31.02.2027", "29.02.2027", "2027-02-30", "15.13.2027"])
    assert.throws(() => marketingDueDate(date), /ДД.ММ.ГГГГ/);
});
test("checkbox restores previous status and nested routes stay inside marketing", () => {
  const t = { status: "waiting", last_open_status: "todo" } as MarketingTask;
  const done = { ...t, ...completionChange(t, true) } as MarketingTask;
  assert.equal(done.status, "done");
  assert.equal(completionChange(done, false).status, "waiting");
  assert.deepEqual(marketingRoute("#/marketing/direction/site"), {
    direction: "site",
    task: "",
  });
  assert.deepEqual(marketingRoute("#/marketing/task/M-001"), {
    direction: "",
    task: "M-001",
  });
});
test("marketing permissions, hidden sources/comments, completion concurrency and assignee limits", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
 create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;
 create table lab(id uuid primary key);create table lab_member(lab_id uuid references lab,user_id uuid references auth.users,role text,primary key(lab_id,user_id));alter table lab_member enable row level security;grant select on lab_member to authenticated;create policy self on lab_member for select to authenticated using(user_id=auth.uid());
 create function is_member(p_lab uuid) returns boolean language sql stable security definer set search_path=public as $$select exists(select 1 from lab_member where lab_id=p_lab and user_id=auth.uid())$$;
 create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint);create table storage.objects(id uuid,name text,bucket_id text);alter table storage.objects enable row level security;grant usage on schema storage to authenticated;grant select,insert on storage.objects to authenticated;`);
    await db.exec(
      await readFile(
        new URL(
          "../supabase/migrations/20261227162206_marketing_workspace.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    await db.exec(`insert into auth.users values('${dev}'),('${editor}'),('${outsider}');insert into lab values('${lab}');insert into lab_member values('${lab}','${dev}','admin',true),('${lab}','${editor}','editor',false);
 insert into marketing_direction(lab_id,id,title) values('${lab}','site','Сайт');insert into marketing_project(lab_id,id,parent_id,title) values('${lab}','seo','site','SEO');insert into marketing_person(lab_id,id,name) values('${lab}','a','А'),('${lab}','b','Б'),('${lab}','c','В');
 insert into marketing_task(lab_id,id,parent_id,title,status) values('${lab}','M-001','seo','Task','waiting');insert into marketing_source values('${lab}','M-001','[{"excerpt":"PRIVATE_SOURCE"}]');
 insert into workspace_comment(lab_id,scope,body,is_hidden,author_id) values('${lab}','site:overview','PRIVATE_COMMENT',true,'${dev}'),('${lab}','marketing:task:M-001','PUBLIC_COMMENT',false,'${dev}');set role authenticated;set request.jwt.claim.sub='${editor}';`);
    assert.equal(
      (await db.query("select * from marketing_source")).rows.length,
      0,
    );
    assert.equal(
      (await db.query("select * from workspace_comment")).rows.length,
      1,
    );
    await assert.rejects(
      () =>
        db.query(
          `insert into workspace_comment(lab_id,scope,body,is_hidden) values($1,'site:overview','secret',true)`,
          [lab],
        ),
      /row-level security/,
    );
    await assert.rejects(
      () =>
        db.exec(
          `update lab_member set is_developer=true where user_id='${editor}'`,
        ),
      /permission denied/,
    );
    let result = (
      await db.query<any>("select marketing_save_task($1,$2,1,$3) task", [
        lab,
        "M-001",
        JSON.stringify({ completed: true, assignees: ["a", "b"] }),
      ])
    ).rows[0].task;
    assert.equal(result.status, "done");
    assert.equal(result.last_open_status, "waiting");
    assert.equal(result.version, 2);
    await assert.rejects(
      () =>
        db.query("select marketing_save_task($1,$2,1,$3)", [
          lab,
          "M-001",
          '{"completed":false}',
        ]),
      /уже изменена/,
    );
    result = (
      await db.query<any>("select marketing_save_task($1,$2,2,$3) task", [
        lab,
        "M-001",
        '{"completed":false}',
      ])
    ).rows[0].task;
    assert.equal(result.status, "waiting");
    for (const ids of [["a", "b", "c"], ["a", "a"], ["unknown"]])
      await assert.rejects(
        () =>
          db.query("select marketing_save_task($1,$2,3,$3)", [
            lab,
            "M-001",
            JSON.stringify({ assignees: ids }),
          ]),
        /до двух/,
      );
    result = (
      await db.query<any>("select marketing_save_task($1,$2,3,$3) task", [
        lab,
        "M-001",
        JSON.stringify({
          title: "Новое название",
          description: "Новое описание",
          due: "2027-01-15",
          parent_id: "seo",
          status: "active",
          assignees: ["b", "c"],
        }),
      ])
    ).rows[0].task;
    assert.equal(result.title, "Новое название");
    assert.equal(result.description, "Новое описание");
    assert.equal(result.due, "2027-01-15");
    assert.equal(result.status, "active");
    assert.deepEqual(result.assignees, ["b", "c"]);
    assert.equal(
      JSON.stringify(
        (await db.query<any>("select marketing_snapshot($1) data", [lab])).rows,
      ).includes("PRIVATE_SOURCE"),
      false,
    );
    await db.exec(`set request.jwt.claim.sub='${outsider}'`);
    assert.equal(
      (await db.query("select * from marketing_task")).rows.length,
      0,
    );
    await assert.rejects(
      () =>
        db.query("select marketing_save_task($1,$2,3,$3)", [
          lab,
          "M-001",
          '{"completed":true}',
        ]),
      /Нет доступа/,
    );
    await db.exec(`set request.jwt.claim.sub='${dev}'`);
    assert.equal(
      (await db.query("select * from marketing_source")).rows.length,
      1,
    );
    assert.equal(
      (await db.query("select * from workspace_comment")).rows.length,
      2,
    );
    await db.exec(
      `reset role;update lab_member set is_developer=false where user_id='${dev}';set role authenticated;set request.jwt.claim.sub='${dev}'`,
    );
    assert.equal(
      (await db.query("select * from marketing_source")).rows.length,
      0,
    );
    assert.equal(
      (await db.query("select * from workspace_comment")).rows.length,
      1,
    );
  } finally {
    await db.close();
  }
});
