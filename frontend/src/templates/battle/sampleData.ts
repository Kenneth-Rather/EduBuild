// From scratch: sample questions (every type) for playing Monster Battle
// without the AI, at /dev/battle while running `npm run dev`.

import type { GeneratedGame } from "../../types/questions";

export const SAMPLE_BATTLE_TITLE = "The Water Cycle";

export const SAMPLE_BATTLE: GeneratedGame = {
  questions: [
    {
      type: "multiple_choice",
      question: "What does water turn into when it freezes?",
      choices: ["Ice", "Steam", "Sand"],
      answer: "Ice",
      source: "When water gets very cold, it freezes into ice.",
    },
    {
      type: "true_false",
      question: "Hot water boils and turns into steam.",
      choices: ["True", "False"],
      answer: "True",
      source: "When water gets very hot, it boils and turns into steam.",
    },
    {
      type: "type_answer",
      question:
        "What is it called when water vapor cools and turns back into drops?",
      answer: "condensation",
      accepted_answers: [],
      source:
        "When water vapor cools, it turns back into drops. This is condensation.",
    },
    {
      type: "fill_in_blank",
      question: "Rain, snow and hail are kinds of ___.",
      answer: "precipitation",
      accepted_answers: [],
      source: "Rain, snow and hail are kinds of precipitation.",
    },
    {
      type: "multiple_choice",
      question: "What heats the water in oceans and lakes?",
      choices: ["The moon", "The sun", "The wind", "Fish"],
      answer: "The sun",
      source: "The sun heats water in oceans and lakes.",
    },
    {
      type: "type_answer",
      question: "How many main stages of the water cycle are in this lesson?",
      answer: "4",
      accepted_answers: ["four"],
      source: "The water cycle has four main stages.",
    },
    {
      type: "true_false",
      question: "Clouds are made of tiny drops of water.",
      choices: ["True", "False"],
      answer: "True",
      source: "Clouds are made of tiny drops of water.",
    },
    {
      type: "fill_in_blank",
      question: "When the sun heats water, it ___ into the air.",
      answer: "evaporates",
      accepted_answers: ["evaporate"],
      source: "When the sun heats water, it evaporates into the air.",
    },
  ],
};
