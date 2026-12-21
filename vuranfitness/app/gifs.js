// Exercise name -> GIF file under ./exercise-gifs/ (generic illustration map).
export const EXERCISE_GIFS = Object.freeze({
  "Assisted Pull Ups": "0015-vrhHa6D.gif",
  "Barbell Row": "0027-eZyBC3j.gif",
  "Bench Press": "0025-EIeI8Vf.gif",
  "Bulgarian Split Squat": "0987-arsYEd3.gif",
  "Cable Chest Fly": "1262-w4dLzSx.gif",
  "Cable Curl": "0868-G08RZcQ.gif",
  "Cable Lateral Raises": "0178-goJ6ezq.gif",
  "Cable Pushdown": "0201-3ZflifB.gif",
  "Chest Fly Machine": "1262-w4dLzSx.gif",
  "Crunch": "0274-TFqbd8t.gif",
  "DB Shoulder Press": "0405-znQUdHY.gif",
  "Dumbbell Chest Fly": "0308-yz9nUhF.gif",
  "Dumbbell Chest Press": "1287-REGM1dE.gif",
  "Dumbbell Curl": "0294-NbVPDMW.gif",
  "Dumbbell Lunges": "0336-RRWFUcw.gif",
  "Dumbbell Romanian Deadlift": "1459-rR0LJzx.gif",
  "Dumbbell Shoulder Press": "0405-znQUdHY.gif",
  "Hack Squat": "0046-5VCj6iH.gif",
  "High Row Machine": "0581-nZZZy9m.gif",
  "Hip Thrust": "1409-qKBpF7I.gif",
  "Incline Bench Press": "0047-3TZduzM.gif",
  "Incline Dumbbell Curl": "0315-F3xgbjF.gif",
  "Lateral Raises": "0334-DsgkuIt.gif",
  "Leg Extension": "0585-my33uHU.gif",
  "Leg Press": "2287-V07qpXy.gif",
  "Leg Raises": "0472-I3tsCnC.gif",
  "Machine Lateral Raises": "0584-dRTfGZT.gif",
  "Machine Row": "1350-7I6LNUG.gif",
  "Negative Pull Ups": "0652-lBDjFxJ.gif",
  "Over Head Press": "0091-kTbSH9h.gif",
  "Overhead Triceps Extension": "0092-5uFK1xr.gif",
  "Plank": "0464-CosupLu.gif",
  "Pull Ups": "0652-lBDjFxJ.gif",
  "Romanian DL": "0085-wQ2c4XD.gif",
  "Shoulder Press Machine": "0766-903mzG8.gif",
  "Single Arm Pulldown": "3563-U5INZY6.gif",
  "Skull Crushers": "0060-h8LFzo9.gif",
  "Smith Machine Shoulder Press": "0766-903mzG8.gif",
  "Squat": "0043-qXTaZnJ.gif",
  "T-Bar Row": "1349-BgljGjd.gif",
});

export function gifFor(exerciseName) {
  if (!exerciseName) return null;
  const file = EXERCISE_GIFS[String(exerciseName).trim()];
  return file ? `./exercise-gifs/${file}` : null;
}
