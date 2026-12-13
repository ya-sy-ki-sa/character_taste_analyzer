import type { GenerationOption } from "../../../shared/contracts/generation-response";

export function CharacterSelection({
  options,
  activeId,
  pending,
  onView,
  onSelect,
}: {
  options: GenerationOption[];
  activeId?: string;
  pending: boolean;
  onView(option: GenerationOption): void;
  onSelect(option: GenerationOption): void;
}) {
  return (
    <section className="quality-controls" aria-label="キャラクターの採用">
      <h3>キャラクターの採用</h3>
      {options.map((option) => (
        <article className="quality-option" key={option.id}>
          {options.length > 1 && <h4>{option.character.identity.name}</h4>}
          <div className="button-row">
            {options.length > 1 && (
              <button
                className="button"
                type="button"
                onClick={() => onView(option)}
                aria-pressed={activeId === option.id}
              >
                この案の設定を見る
              </button>
            )}
            <button
              className="button button-primary"
              type="button"
              disabled={pending || option.selected}
              onClick={() => onSelect(option)}
            >
              {option.selected ? "採用済み" : "このキャラクターを採用"}
            </button>
          </div>
        </article>
      ))}
    </section>
  );
}
