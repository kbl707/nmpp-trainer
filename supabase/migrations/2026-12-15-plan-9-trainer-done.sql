-- Plan page, ninth shape (brief UNIFY-1-trainer-link, step 1 of
-- UNIFY-0-trainer-into-plan): a finished trainer set marks its plan stop done
-- at once. Until now the plan learned about a result only when school-sync
-- rebuilt it, a few times a day.
-- Runs after supabase/migrations/2026-12-11-plan-8-media-off.sql. See SPEC.md §14.4.
-- Safe to run twice.
--
-- New: the trigger function plan_trainer_done() and the trigger
-- plan_trainer_done on `results`, after insert, for each row. A result with
-- interrupted = false finds its set's learner in task_sets (never the row's
-- own `learner`, which the client writes), then that learner's card
-- plan_lessons with kind = 'trainer' and ext_key = 'trainer:' || <set id>, and
-- on it turns the steps of kind 'trainer' that are open or ticked into
-- auto_done (ticked_at and every other column stay); approved and auto_done
-- steps are not touched. When a step changed, the card's day is synced
-- (plan_day_sync), so the day's ten come with it. No card, no such step:
-- nothing happens.
--
-- A result is never lost because of the plan: all of the above runs in a
-- block that catches any error and only raises a warning; the trigger always
-- returns the new row unchanged.
--
-- No table change. No change of plan_tick, plan_day_sync, plan_put_day,
-- plan_day, the stars, the sign-in or the setup. The trainer keeps saving
-- results exactly as before.

create or replace function plan_trainer_done()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_learner text;
  v_lesson uuid;
  v_day date;
  v_n int;
begin
  if new.interrupted is distinct from false then
    return new;
  end if;

  begin
    select t.learner into v_learner from task_sets t where t.id = new.task_set_id;

    select l.id, l.day into v_lesson, v_day
    from plan_lessons l
    where l.learner = v_learner and l.kind = 'trainer'
      and l.ext_key = 'trainer:' || new.task_set_id::text;

    if v_lesson is not null then
      update plan_steps s
        set state = 'auto_done'
        where s.lesson_id = v_lesson and s.kind = 'trainer'
          and s.state in ('open', 'ticked');
      get diagnostics v_n = row_count;
      -- every changed step sits on this one card, so one sync of its day
      if v_n > 0 then
        perform plan_day_sync(v_learner, v_day);
      end if;
    end if;
  exception when others then
    raise warning 'plan_trainer_done: result % kept, plan not changed: % (%)',
      new.id, sqlerrm, sqlstate;
  end;

  return new;
end;
$$;

drop trigger if exists plan_trainer_done on results;
create trigger plan_trainer_done
  after insert on results
  for each row execute function plan_trainer_done();

-- Who may call what -----------------------------------------------------------
-- Nobody calls it directly; the trigger runs it as its owner.
revoke execute on function plan_trainer_done() from public, anon, authenticated;
