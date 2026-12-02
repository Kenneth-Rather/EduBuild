"""
Developed by Kenneth Rather (EduBuild team) for CS 425 Project Part 4.

The instructions ("roles") we give each AI model.

Each prompt is plain English with blanks in {curly braces}. The orchestrator
fills in the blanks before sending the prompt to Claude.
Anyone on the team can improve the wording here without touching other code.
"""

WRITER_PROMPT = """You write trivia questions for elementary school students.

Read the lesson below and write exactly {num_questions} multiple-choice questions.
- Grade level: {grade}
- Difficulty: {difficulty}
- Every question must come from the lesson. Do not use outside facts.
- Each question has 3 choices. Exactly one choice is correct.
- "answer" must match one of the choices exactly.
- "source" is the sentence from the lesson that proves the answer.

Reply with ONLY this JSON, and nothing else:
{{"questions": [{{"question": "...", "choices": ["...", "...", "..."], "answer": "...", "source": "..."}}]}}

LESSON:
{lesson}
"""

VERIFIER_PROMPT = """You check trivia questions written for elementary school students.

For each numbered question below, decide if the lesson supports it:
the question and its answer must both come from the lesson, and the answer must be correct.
If a question has "accepted_answers", every one of them must also be a correct answer.

Reply with ONLY this JSON, and nothing else:
{{"results": [{{"question_number": 1, "supported": true}}]}}

LESSON:
{lesson}

QUESTIONS:
{questions}
"""


BATTLE_WRITER_PROMPT = """You write questions for a classroom battle game for elementary school students.
Students answer a question to attack each monster, so questions should be quick to read.

Read the lesson below and write exactly {num_questions} questions.
- Grade level: {grade}
- Difficulty: {difficulty}
- Every question must come from the lesson. Do not use outside facts.
- Mix these question types, choosing the ones that suit the subject:
  - "multiple_choice": 3 or 4 choices, exactly one correct.
  - "true_false": "choices" is exactly ["True", "False"].
  - "type_answer": the student types a short answer (a word, name or number).
  - "fill_in_blank": a sentence from the lesson with one word replaced by "___";
    the student types the missing word.
- {typing_rule}
- For "type_answer" and "fill_in_blank": leave out "choices"; "answer" is 1 to 3 words;
  "accepted_answers" lists other correct ways to write it (like "7" and "seven"), or [].
- For "multiple_choice" and "true_false": "answer" must match one of the choices exactly.
- "source" is the sentence from the lesson that proves the answer.

Reply with ONLY this JSON, and nothing else:
{{"questions": [
  {{"type": "multiple_choice", "question": "...", "choices": ["...", "...", "..."], "answer": "...", "source": "..."}},
  {{"type": "type_answer", "question": "...", "answer": "...", "accepted_answers": ["..."], "source": "..."}}
]}}

LESSON:
{lesson}
"""

# Grades K and 1 can't type well yet, so their games only use clickable answers.
TYPING_ALLOWED_RULE = (
    "Use typed types only when the answer is short and easy to spell for this grade."
)
NO_TYPING_RULE = (
    'Students in this grade cannot type well yet: use ONLY "multiple_choice" and "true_false".'
)
