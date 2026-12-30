const PAGE = "M16 4H42L58 20V50A10 10 0 0 1 48 60H16A10 10 0 0 1 6 50V14A10 10 0 0 1 16 4Z";
const FOLD = "M42 4L58 20H46A4 4 0 0 1 42 16Z";
const LETTER = "M0 0H20V5.5L8 14.5H20V20H0V14.5L12 5.5H0Z";

/** Z-Note's icon. "z" (one letter) stays readable when small; "zn" (Z and
 *  N) is for bigger spots like the login page. Same drawing as app/icon.svg. */
export function Logo({ size, letters = "z" }: { size: number; letters?: "z" | "zn" }) {
  return (
    <svg className="zn-logo shrink-0" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <path className="zn-logo-page" d={PAGE} fill="#2F5D50" />
      <path className="zn-logo-fold" d={FOLD} fill="#6FB79E" />
      {letters === "z" ? (
        <path d="M18 25H46V32L30 45H46V52H18V45L34 32H18Z" fill="#FAFAF8" />
      ) : (
        <>
          <path d={LETTER} transform="translate(10 29)" fill="#FAFAF8" />
          <path d={LETTER} transform="translate(54 29) rotate(90)" fill="#6FB79E" />
        </>
      )}
    </svg>
  );
}
