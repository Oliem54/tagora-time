import { readSmsAction } from "@/app/lib/horodateur-premium-2027/sms-action.server";

import SmsReplyClient from "./SmsReplyClient";

type PageProps = { params: Promise<{ token: string }> };

export default async function SmsReplyPage({ params }: PageProps) {
  const { token } = await params;
  const view = await readSmsAction(decodeURIComponent(token));
  return (
    <SmsReplyClient
      token={decodeURIComponent(token)}
      initial={{
        state: view.state,
        message: view.message,
        choices: (view.choices ?? []).map((choice) => ({
          choice: choice.choice,
          label: choice.label,
        })),
      }}
    />
  );
}
