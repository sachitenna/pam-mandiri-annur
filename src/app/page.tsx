import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";

export default async function Home() {
  const user = await getSessionUser();
  if (user) redirect("/dashboard");

  const count = await prisma.user.count();
  redirect(count === 0 ? "/setup" : "/login");
}
