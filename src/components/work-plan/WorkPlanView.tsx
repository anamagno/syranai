"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { Clock, Kanban, LayoutGrid, Users } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { WorkPlanData } from "@/lib/queries/work-plan";
import { TaskBoard } from "./TaskBoard";
import { TaskTracking } from "./TaskTracking";
import { Workload } from "./Workload";

/** Work Plan (Base44 WorkTimelines): Task Board, Task Tracking, Workload. Refreshes every 15 s like Base44. */
export function WorkPlanView({ data }: { data: WorkPlanData }) {
  const router = useRouter();
  useEffect(() => {
    const i = setInterval(() => { if (document.visibilityState === "visible") router.refresh(); }, 15_000);
    return () => clearInterval(i);
  }, [router]);

  const showWorkload = data.me.role === "supervisor" || data.me.department === "Logistics";

  return (
    <div className="p-6 md:p-8 max-w-7xl mx-auto space-y-6">
      <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}>
        <h1 className="text-3xl font-bold flex items-center gap-3"><Clock className="w-8 h-8 text-primary" /> Work Plan</h1>
        <p className="text-muted-foreground mt-1">Track order progress and manage tasks</p>
      </motion.div>

      <Tabs defaultValue="board">
        <TabsList className="mb-4">
          <TabsTrigger value="board" className="flex items-center gap-2"><Kanban className="w-4 h-4" /> Task Board</TabsTrigger>
          <TabsTrigger value="tracking" className="flex items-center gap-2"><LayoutGrid className="w-4 h-4" /> Task Tracking</TabsTrigger>
          {showWorkload && <TabsTrigger value="workload" className="flex items-center gap-2"><Users className="w-4 h-4" /> Workload</TabsTrigger>}
        </TabsList>
        <TabsContent value="board"><TaskBoard data={data} /></TabsContent>
        <TabsContent value="tracking"><TaskTracking data={data} /></TabsContent>
        {showWorkload && <TabsContent value="workload"><Workload data={data} /></TabsContent>}
      </Tabs>
    </div>
  );
}
