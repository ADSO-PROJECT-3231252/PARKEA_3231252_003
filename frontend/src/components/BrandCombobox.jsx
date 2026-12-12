import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, RefreshCw } from 'lucide-react';
import { brandByName, findBrand, matchBrands } from '../utils/brandRules';
import { BRAND_PLACEHOLDER, brandHint, brandNotFound, brandSuggestions, orList } from '../utils/brandMessages';
import { loadErrorText } from '../utils/errorMessages';

// #429: the brand of a vehicle, chosen from the list of its type. It follows
// the combobox of ARIA 1.2 with a listbox, "list autocomplete" without
// automatic selection (https://www.w3.org/WAI/ARIA/apg/patterns/combobox/):
// - Typing filters the list, ignoring capitals and accents, by the start of
//   the name, of any of its words or of an alias ("benz" finds Mercedes-Benz).
// - Down and Up open the list and move through it, Enter chooses, Escape
//   closes it (and, with it closed, empties the field), Tab leaves it.
// - A message only for screen readers says how many brands there are, or
//   that there is none and which ones are close ("¿Quisiste decir Suzuki?").
// - The focus stays in the field: aria-activedescendant says which option is
//   marked, so the text can still be edited.
// It is not a <datalist>, whose list each browser shows its own way (or does
// not show) and which does not say how many brands there are.
//
// `value` is the text of the field and `onChange(text, { chosen })` gives
// the new one (chosen: an option of the list was picked). `list` is the
// answer of useVehicleBrands. Without a type the field is disabled.
export default function BrandCombobox({ id = 'brand', value, onChange, vehicleType, list, error }) {
    const listboxId = `${id}-listbox`;
    const optionId = (index) => `${id}-option-${index}`;
    const inputRef = useRef(null);

    const [open, setOpen] = useState(false);
    const [active, setActive] = useState(-1);
    // What the person typed. After choosing a brand it is empty, so opening
    // the list again shows all of them, with the chosen one marked.
    const [query, setQuery] = useState('');
    // The form empties the field when the type changes: then nothing filters
    const filter = value === '' ? '' : query;

    const ready = list.state === 'done';
    const brands = useMemo(() => (ready ? list.brands : []), [ready, list.brands]);
    const matches = useMemo(() => matchBrands(brands, filter), [brands, filter]);
    // With no brand that starts like what was typed, the closest names
    const suggestions = useMemo(
        () => (ready && matches.length === 0 ? brandSuggestions(brands, filter) : []),
        [ready, matches, brands, filter],
    );
    const notFound = ready && matches.length === 0;
    const options = notFound
        ? suggestions.map((name) => ({ name, alias: null, suggested: true }))
        : matches.map((match) => ({ ...match, suggested: false }));

    // The chosen brand, marked with a check in the list
    const chosen = ready ? findBrand(brands, value)?.name : undefined;

    // The marked option is kept in view while the arrows move through a long
    // list (jsdom has no scrollIntoView)
    useEffect(() => {
        if (open && active >= 0) document.getElementById(optionId(active))?.scrollIntoView?.({ block: 'nearest' });
    });

    // The chosen brand among the options, or -1
    const chosenIndex = options.findIndex(({ name }) => name === chosen);

    // The option to mark when the list opens with the arrows: the chosen
    // brand, or else the first one (Down) or the last one (Up)
    const startAt = (fromEnd) => {
        if (chosenIndex >= 0) return chosenIndex;
        if (options.length === 0) return -1;
        return fromEnd ? options.length - 1 : 0;
    };

    // The list opens from its start, or where the marked option is: it keeps
    // where it was scrolled the last time it was open
    const openList = (marked) => {
        const listbox = document.getElementById(listboxId);
        if (listbox) listbox.scrollTop = 0;
        setOpen(true);
        setActive(marked);
    };

    const close = () => {
        setOpen(false);
        setActive(-1);
    };

    const choose = (name) => {
        setQuery('');
        close();
        onChange(name, { chosen: true });
    };

    const handleInput = (e) => {
        setQuery(e.target.value);
        openList(-1);
        onChange(e.target.value, { chosen: false });
    };

    const handleKeyDown = (e) => {
        switch (e.key) {
            case 'ArrowDown':
                e.preventDefault();
                // Alt+Down only opens the list
                if (!open) openList(e.altKey ? -1 : startAt(false));
                else if (options.length > 0) setActive((index) => (index + 1) % options.length);
                break;
            case 'ArrowUp':
                e.preventDefault();
                if (!open) openList(e.altKey ? -1 : startAt(true));
                else if (options.length > 0) setActive((index) => (index <= 0 ? options.length - 1 : index - 1));
                break;
            case 'Enter':
                // With an option marked, Enter chooses it and does not send
                // the form. Without one, the form is sent as usual.
                if (open && active >= 0 && options[active]) {
                    e.preventDefault();
                    choose(options[active].name);
                } else if (open) {
                    close();
                }
                break;
            case 'Escape':
                if (open) {
                    e.preventDefault();
                    close();
                } else if (value !== '') {
                    // The empty field no longer filters (see filter)
                    e.preventDefault();
                    onChange('', { chosen: false });
                }
                break;
            case 'Home':
            case 'End':
            case 'ArrowLeft':
            case 'ArrowRight':
                // These move in the text, which takes the focus back from the list
                setActive(-1);
                break;
            default:
                break;
        }
    };

    // On leaving the field, a brand of the list written with other capitals,
    // accents or spaces ("mercedes benz") is shown as the list writes it: it
    // is that brand, so it counts as chosen, and what is seen is what is sent
    const handleBlur = () => {
        close();
        if (!ready) return;
        const same = brandByName(brands, value);
        if (!same) return;
        setQuery('');
        onChange(same.name, { chosen: true });
    };

    // A click opens the list with the chosen brand marked, if there is one
    const handleClick = () => {
        if (!open) openList(chosenIndex);
    };

    // The button of the arrow opens and closes the list. It is not reached
    // with Tab (the arrows of the field do the same), and it keeps the focus
    // in the field.
    const handleToggle = () => {
        if (open) close();
        else openList(chosenIndex);
        inputRef.current?.focus();
    };

    let status = '';
    if (open && list.state === 'loading') status = 'Cargando las marcas…';
    else if (open && notFound) {
        status = suggestions.length > 0
            ? `${brandNotFound(vehicleType)} ¿Quisiste decir ${orList(suggestions)}?`
            : brandNotFound(vehicleType);
    } else if (open && ready) status = matches.length === 1 ? '1 marca encontrada.' : `${matches.length} marcas encontradas.`;

    const disabled = !vehicleType;
    // Under the field: the error, or else the help. The failure to load the
    // list stays with the error, since its button is the way to fix it.
    const errorId = `${id}-error`;
    const hintId = `${id}-hint`;
    const listFailed = list.state === 'error';
    const describedBy = [error && errorId, (listFailed || !error) && hintId].filter(Boolean).join(' ');
    const showPopup = open && (list.state === 'loading' || ready);
    // aria-expanded says whether the listbox is shown. While the list loads,
    // or when nothing fits, only a message is shown, which the status message
    // already says.
    const expanded = showPopup && options.length > 0;

    return (
        <>
            <label htmlFor={id} className="block text-label text-neutral-700">
                Marca <span className="text-danger">*</span>
            </label>
            <div className="relative mt-1">
                <input
                    ref={inputRef}
                    id={id}
                    name={id}
                    type="text"
                    role="combobox"
                    aria-autocomplete="list"
                    aria-expanded={expanded}
                    aria-controls={listboxId}
                    aria-activedescendant={active >= 0 ? optionId(active) : undefined}
                    aria-invalid={Boolean(error)}
                    aria-describedby={describedBy}
                    autoComplete="off"
                    spellCheck={false}
                    disabled={disabled}
                    value={value}
                    onChange={handleInput}
                    onKeyDown={handleKeyDown}
                    onBlur={handleBlur}
                    onClick={handleClick}
                    placeholder={BRAND_PLACEHOLDER[vehicleType] ?? 'Ejemplo: Mazda'}
                    className={`w-full rounded-md border py-2.5 pl-3 pr-10 text-body text-neutral-900 placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-parkea-600 disabled:cursor-not-allowed disabled:bg-neutral-100 ${error ? 'border-danger' : 'border-neutral-200'
                        }`}
                />
                <button
                    type="button"
                    tabIndex={-1}
                    aria-label="Mostrar las marcas"
                    aria-expanded={expanded}
                    aria-controls={listboxId}
                    disabled={disabled}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={handleToggle}
                    className="absolute right-0 top-0 flex h-full w-10 items-center justify-center rounded-r-md text-neutral-500 disabled:cursor-not-allowed"
                >
                    <ChevronDown className={`h-4 w-4 transition-transform motion-reduce:transition-none ${showPopup ? 'rotate-180' : ''}`} aria-hidden="true" />
                </button>

                {/* A click in the list keeps the focus in the field, so the
                    list does not close before the click chooses. Below 26rem
                    the list also takes the width of the icon of the row (2.5rem
                    plus the gap of 1rem, see FieldRow), so brands such as
                    Mitsubishi or International fit whole on a phone with large
                    text. #496: with a bigger text or more spacing that icon is
                    hidden below 26rem, so there the list stays under the field,
                    1rem wider on each side (data-brand-list, index.css). */}
                <div
                    data-brand-list
                    hidden={!showPopup}
                    onMouseDown={(e) => e.preventDefault()}
                    className="absolute left-0 right-0 top-full z-20 mt-1 rounded-md border border-neutral-200 bg-white py-1 shadow-lg max-[26rem]:-left-14"
                >
                    {list.state === 'loading' && (
                        <p className="px-3 py-2 text-caption text-neutral-600">Cargando las marcas…</p>
                    )}
                    {notFound && (
                        <p className="px-3 py-2 text-caption text-neutral-700">{brandNotFound(vehicleType)}</p>
                    )}
                    {/* The list scrolls, and it can take the focus (-1: not with
                        Tab), as a listbox can; the focus stays in the field */}
                    <ul
                        id={listboxId}
                        role="listbox"
                        aria-label="Lista de marcas"
                        tabIndex={-1}
                        hidden={options.length === 0}
                        className="max-h-60 overflow-y-auto"
                    >
                        {options.map((option, index) => (
                            <li
                                key={option.name}
                                id={optionId(index)}
                                role="option"
                                aria-selected={index === active}
                                onClick={() => choose(option.name)}
                                className={`flex cursor-pointer items-center justify-between gap-2 px-3 py-2.5 text-body text-neutral-900 hover:bg-parkea-50 ${index === active ? 'bg-parkea-50 outline-2 -outline-offset-2 outline-parkea-600' : ''
                                    }`}
                            >
                                {option.suggested ? (
                                    <span className="min-w-0 break-words">
                                        ¿Quisiste decir <strong className="font-medium">{option.name}</strong>?
                                    </span>
                                ) : (
                                    <span className="min-w-0 break-words">
                                        {option.name}
                                        {option.alias && <span className="text-neutral-600"> ({option.alias})</span>}
                                    </span>
                                )}
                                {option.name === chosen && <Check className="h-4 w-4 shrink-0 text-parkea-600" aria-hidden="true" />}
                            </li>
                        ))}
                    </ul>
                </div>
            </div>

            <p role="status" className="sr-only">
                {status}
            </p>

            {error && (
                <p id={errorId} role="alert" className="mt-1 text-caption text-danger">
                    {error}
                </p>
            )}
            {listFailed && (
                <div id={hintId} className="mt-1 flex flex-wrap items-center gap-2">
                    <p role="alert" className="text-caption text-danger">
                        {loadErrorText('No pudimos cargar las marcas.', list.failure)}
                    </p>
                    <button
                        type="button"
                        onClick={() => {
                            // The button goes away as soon as the list is asked
                            // again: the focus goes back to the field, where the
                            // brand is chosen, instead of being lost
                            list.retry();
                            inputRef.current?.focus();
                        }}
                        className="flex items-center gap-1.5 rounded-md border border-danger px-3 py-1 text-label text-danger transition-colors hover:bg-danger-soft"
                    >
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        Reintentar
                    </button>
                </div>
            )}
            {!listFailed && !error && (
                <p id={hintId} className="mt-1 text-caption text-neutral-600">
                    {brandHint(vehicleType)}
                </p>
            )}
        </>
    );
}
