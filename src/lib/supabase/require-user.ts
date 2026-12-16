import "server-only";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { serverSupabase } from "./server";

export async function requireUser(next = "/thiep-cua-toi") {
  await connection();
  const client = await serverSupabase();
  if (!client) redirect("/dang-nhap?auth_error=config");
  const { data: { user }, error } = await client.auth.getUser();
  if (error || !user) redirect(`/dang-nhap?${new URLSearchParams({ next })}`);
  return user;
}
