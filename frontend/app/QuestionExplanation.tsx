import { getCopy, type Language } from "./i18n";

export type Explanation = {
  text: string;
  language: Language;
  article: string;
  source_title: string;
  source_url: string;
  checked_on: string;
};

export default function QuestionExplanation({
  explanation,
  language,
}: {
  explanation: Explanation | null;
  language: Language;
}) {
  const copy = getCopy(language);

  if (!explanation) return <p className="mt-3 text-sm opacity-75">{copy.explanationNotReady}</p>;

  return (
    <aside className="mt-5 rounded-xl bg-white p-5 text-ink">
      <h2 className="text-xl font-bold">{copy.answerExplanation}</h2>
      {explanation.language !== language && <p className="mt-2 text-sm text-ink/75">{copy.explanationInPolish}</p>}
      <p lang={explanation.language} className="mt-2 leading-relaxed">{explanation.text}</p>
      <p className="mt-3 text-sm text-ink/75">
        {copy.lawBasis}: {explanation.article}. {copy.explanationChecked}: {explanation.checked_on}
      </p>
      <a
        className="mt-2 inline-block text-sm font-semibold underline underline-offset-4"
        href={explanation.source_url}
        target="_blank"
        rel="noreferrer"
      >
        {explanation.source_title}
      </a>
    </aside>
  );
}
