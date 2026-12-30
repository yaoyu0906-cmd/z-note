import Link from "next/link";
import { Logo } from "@/components/ui";

/** Any address that isn't a Z-Note page. Matches the app's look instead
 *  of the plain default 404, with a way back. */
export default function NotFound() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-paper dark:bg-paperDark px-6">
      <div className="max-w-sm text-center">
        <Link href="/" aria-label="Home" className="zn-home inline-block">
          <Logo size={48} />
        </Link>
        <h1 className="mt-4 text-2xl font-semibold text-ink dark:text-inkDark">Page not found</h1>
        <p className="mt-2 text-sm text-graphite dark:text-graphiteDark">
          There&apos;s nothing at this address. It may have been mistyped, or the link is out of date.
        </p>
        <Link
          href="/"
          className="mt-6 inline-flex items-center rounded-md bg-accent dark:bg-accentDark px-4 py-2 text-sm font-medium text-white dark:text-paperDark hover:opacity-90"
        >
          Back to Z-Note
        </Link>
      </div>
    </main>
  );
}
