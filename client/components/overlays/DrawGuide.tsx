"use client";

import { useEffect, useState } from "react";
import { MousePointer2, Check, X } from "lucide-react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";

interface DrawGuideProps {
  onFinish: () => void;
  onCancel: () => void;
  mode?: "rail" | "route";
}

export default function DrawGuide({ onFinish, onCancel, mode = "route" }: DrawGuideProps) {
  const [hintVisible, setHintVisible] = useState(true);

  useEffect(() => {
    const t = setTimeout(() => setHintVisible(false), 5000);
    return () => clearTimeout(t);
  }, []);

  return (
    <div className="absolute top-4 left-1/2 -translate-x-1/2 z-40 pointer-events-none max-md:top-14 max-md:w-[calc(100vw-1rem)]">
      <div className="pointer-events-auto flex flex-col items-center gap-3">
        <Card padding={2} className="w-full shadow-md">
          <Banner
            status="info"
            title={mode === "rail" ? "Click to place points for the train line" : "Click to place points along the new route"}
            description={hintVisible ? "Double-click or press Enter to finish" : undefined}
            icon={<MousePointer2 aria-hidden />}
          />
          <div className="flex justify-end gap-2 px-2 pt-2">
            <Button label="Cancel" variant="ghost" icon={<X aria-hidden />} size="sm" onClick={onCancel} />
            <Button label="Finish drawing" variant="primary" icon={<Check aria-hidden />} size="sm" onClick={onFinish} />
          </div>
        </Card>
      </div>
    </div>
  );
}
