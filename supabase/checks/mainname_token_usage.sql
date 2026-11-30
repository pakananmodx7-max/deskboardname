-- KrunameClass — READ-ONLY: where เมนเนม's input tokens come from, per web question.
-- No prompt text is shown — only sizes. Run in the SQL Editor.
--   turn        = the question's place in its conversation (1 = a new chat)
--   our_chars   = what Class N itself sent: the question + the page context
--   input/output tokens and duration = what the Hermes runtime reported for the whole job
-- Reading it: if turn 1 of a NEW chat is already large, the size is Hermes's own
-- (its system prompt, memory, skills, tool schemas) times the number of model calls;
-- if the same chat grows turn after turn, earlier turns are being carried along.
with j as (
  select id, conversation_id, created_at, status, error_code,
         row_number() over (partition by conversation_id order by created_at) as turn,
         char_length(prompt) + octet_length(context::text) as our_chars,
         input_tokens, output_tokens, duration_ms, tool_calls, model
  from public.hermes_jobs
  where kind = 'assistant'
)
select to_char(created_at at time zone 'Asia/Bangkok', 'MM-DD HH24:MI') as at,
       right(conversation_id::text, 6) as chat, turn, status, our_chars,
       input_tokens, output_tokens,
       case when input_tokens > 0 then round(input_tokens::numeric / greatest(our_chars, 1), 1) end as tokens_per_our_char,
       round(duration_ms / 1000.0, 1) as seconds, tool_calls, model
from j
order by created_at desc
limit 30;
