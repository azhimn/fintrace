export { auth as proxy } from "@/auth";

export const config = {
  // Everything signs in first, except auth itself, share links (their token is the key), the reminders route (it checks its own secret) and the files an installed app fetches on its own.
  matcher: ["/((?!api/auth|api/reminders|login|share/|_next/static|_next/image|favicon.ico|icon.svg|apple-icon.png|icons/|manifest.webmanifest|sw.js).*)"],
};
