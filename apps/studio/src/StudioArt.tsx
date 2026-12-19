/** Miniature editable chart with a pair of neighbouring widgets. */
export function StudioArt() {
  return (
    <svg
      className="studio-art"
      aria-hidden="true"
      viewBox="0 0 360 200"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.55"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <defs>
        <pattern id="studio-grid" width="13" height="13" patternUnits="userSpaceOnUse">
          <path d="M13 0H0V13" opacity=".26" strokeWidth=".8" />
        </pattern>
        <pattern id="studio-hatch" width="4" height="4" patternUnits="userSpaceOnUse">
          <path d="M0 4 4 0" opacity=".55" strokeWidth=".85" />
        </pattern>
        <path
          id="studio-corner"
          d="M-3 -3H3V3H-3Z"
          fill="var(--te-panel)"
          stroke="var(--te-accent)"
        />
      </defs>
      <g strokeWidth="1" opacity=".45">
        <path strokeDasharray="3 5" d="M7 34H352M7 166H352M86 10V188M274 10V188" />
        <path d="M21 12v10m-5-5h10M335 12v10m-5-5h10M21 178v10m-5-5h10M335 178v10m-5-5h10" />
      </g>
      <g className="art-flank" transform="rotate(-12 76 103)">
        <rect x="25" y="52" width="111" height="102" rx="8" fill="var(--te-panel)" />
        <path d="M25 71H136M35 62H52M35 137H110" />
        <path
          d="M38 131V111H48V131ZM56 131V88H66V131ZM74 131V98H84V131Z"
          fill="var(--te-accent)"
          stroke="none"
        />
      </g>
      <g className="art-flank" transform="rotate(12 284 103)">
        <rect x="216" y="52" width="116" height="102" rx="8" fill="var(--te-panel)" />
        <path d="M216 71H332M307 62H321" />
        <g transform="translate(289 112) rotate(-90)" strokeWidth="13" strokeLinecap="butt">
          <circle r="22" strokeDasharray="82 140" />
          <circle
            r="22"
            strokeDasharray="37 140"
            strokeDashoffset="-85"
            stroke="var(--te-accent)"
          />
          <circle r="22" strokeDasharray="10 140" strokeDashoffset="-125" stroke="#eba576" />
        </g>
      </g>
      <g className="art-chart">
        <rect
          x="94"
          y="43"
          width="188"
          height="132"
          rx="8"
          fill="url(#studio-hatch)"
          stroke="none"
        />
        <rect
          x="86"
          y="34"
          width="188"
          height="132"
          rx="8"
          fill="var(--te-panel)"
          strokeWidth="2"
        />
        <path d="M86 59H274M99 47H140M244 47H247M252 47H255M260 47H263" />
        <path fill="url(#studio-grid)" stroke="none" d="M102 74H258V150H102Z" />
        <path d="M102 74V150H258" />
        <g className="art-line" stroke="var(--te-accent)">
          <path
            d="M103 130 127 119 146 125 174 99 196 111 231 80 255 91V149H103Z"
            stroke="none"
            fill="var(--te-accent)"
            opacity=".09"
          />
          <path d="M103 130 127 119 146 125 174 99 196 111 231 80 255 91" strokeWidth="3" />
          <g fill="var(--te-panel)" strokeWidth="2">
            <circle cx="127" cy="119" r="3.5" />
            <circle cx="146" cy="125" r="3.5" />
            <circle cx="174" cy="99" r="3.5" />
            <circle cx="196" cy="111" r="3.5" />
            <circle cx="231" cy="80" r="3.5" />
          </g>
        </g>
        <use href="#studio-corner" x="86" y="34" />
        <use href="#studio-corner" x="274" y="34" />
        <use href="#studio-corner" x="86" y="166" />
        <use href="#studio-corner" x="274" y="166" />
      </g>
      <path
        className="art-cursor"
        d="M236 132 271 150 256 154 250 168Z"
        fill="var(--te-accent)"
        stroke="var(--te-panel)"
        strokeWidth="2"
      />
    </svg>
  );
}
