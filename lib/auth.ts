import { recovery } from "./recovery";
import { emailStore } from "./otp";
import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { compare } from "bcryptjs";
import { z } from "zod";
import { redirect } from "next/navigation";
import { db, base } from "./db";
import { allow, local } from "./core";
export const login = z.object({
  email: z.string().trim().email().max(200).toLowerCase(),
  password: z
    .string()
    .min(12)
    .max(72)
    .refine((s) => Buffer.byteLength(s) <= 72),
});
export const { auth, handlers, signIn, signOut } = NextAuth({
  secret:
    process.env.AUTH_SECRET ||
    (process.env.VERCEL ? undefined : local("session")),
  trustHost: true,
  useSecureCookies: base().startsWith("https:"),
  session: { strategy: "jwt", maxAge: 8 * 60 * 60 },
  callbacks: {
    jwt({ token, user }) {
      if (user)
        token.version = (user as typeof user & { version: number }).version;
      return token;
    },
    async session({ session, token }) {
      const u = token.sub
        ? await db.user.findUnique({ where: { id: token.sub } })
        : null;
      if (!u || token.version !== u.updatedAt.getTime())
        return { ...session, user: { ...session.user, email: "", id: "" } };
      return {
        ...session,
        user: { ...session.user, id: u.id, email: u.email },
      };
    },
  },
  providers: [
    Credentials({
      credentials: { email: {}, password: {}, proof: {} },
      async authorize(input, req) {
        if (typeof input.proof === "string") {
          const account = await recovery(
            login.shape.email.parse(input.email),
            "codeLogin",
          );
          if (
            !account ||
            !(await (
              await emailStore()
            ).consumeEmail(input.proof, account.scope, account.user.email))
          )
            return null;
          const u = account.user;
          return { id: u.id, email: u.email, version: u.updatedAt.getTime() };
        }
        const data = login.safeParse(input);
        if (
          !allow("login" + (req.headers.get("x-real-ip") || "local")) ||
          !data.success
        )
          return null;
        const u = await db.user.findUnique({
          where: { email: data.data.email },
        });
        return u && (await compare(data.data.password, u.passwordHash))
          ? { id: u.id, email: u.email, version: u.updatedAt.getTime() }
          : null;
      },
    }),
  ],
});
export async function current() {
  const id = (await auth())?.user?.id;
  return id ? db.user.findUnique({ where: { id } }) : null;
}
export async function requireRole(...roles: string[]) {
  const u = await current();
  if (!u || !roles.includes(u.role)) redirect("/login");
  return u;
}
