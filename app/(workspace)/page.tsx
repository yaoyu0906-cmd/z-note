import { AI_MAINTENANCE_MODE } from "@/lib/ai/maintenance";
import { HomeGreeting } from "@/components/home/HomeGreeting";
import { AIChatEntry } from "@/components/ai/AIChatEntry";
import { RecentNotesGrid } from "@/components/home/RecentNotesGrid";
import { QuickActions } from "@/components/home/QuickActions";
import { Inbox } from "@/components/home/Inbox";
import { TemplateCards } from "@/components/home/TemplateCards";

export default function HomePage() {
  return (
    <div className="max-w-3xl mx-auto p-8 space-y-8">
      <HomeGreeting />
      <QuickActions />
      <TemplateCards />
      <RecentNotesGrid />
      <Inbox />
      {!AI_MAINTENANCE_MODE && <AIChatEntry />}
    </div>
  );
}
