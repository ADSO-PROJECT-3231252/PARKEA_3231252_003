// #428: lucide has no three-wheeler, so the motocarro has an icon of its own
// in the same style: 24 x 24, the color of the text, lines 2 px wide and
// rounded. A mototaxi seen from the side: its roof, the driver in front, one
// wheel in front and two at the back (the far one only peeks out). It only
// adds to the name next to it, so screen readers skip it.
export default function MotocarroIcon({ className, ...props }) {
    return (
        <svg
            xmlns="http://www.w3.org/2000/svg"
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            className={className}
            aria-hidden="true"
            {...props}
        >
            <path d="M4 15V9a4 4 0 0 1 4-4h5a3 3 0 0 1 3 3v3" />
            <path d="M16 11l3 4" />
            <path d="M4 15h11" />
            <path d="M10 5v6h6" />
            <circle cx="7" cy="17.5" r="2" />
            <path d="M10.6 16.2a1.6 1.6 0 0 1 .3 2.6" />
            <circle cx="19" cy="17.5" r="2" />
        </svg>
    );
}
