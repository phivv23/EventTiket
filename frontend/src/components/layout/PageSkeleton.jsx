import React from "react";

export default function PageSkeleton() {
  return (
    <div className="space-y-8 animate-pulse">
      {/* Banner Skeleton */}
      <div className="h-64 sm:h-72 rounded-3xl bg-slate-900/60 border border-slate-800/80 relative overflow-hidden">
        <div className="absolute bottom-6 left-6 right-6 space-y-3">
          <div className="w-24 h-6 rounded-full bg-slate-800" />
          <div className="w-2/3 h-8 rounded-xl bg-slate-800" />
          <div className="w-1/3 h-4 rounded-lg bg-slate-800" />
        </div>
      </div>

      {/* Grid Skeleton */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {[1, 2, 3].map((i) => (
          <div key={i} className="glass-card p-6 rounded-3xl border border-slate-800/80 space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-slate-800" />
            <div className="w-3/4 h-5 rounded-lg bg-slate-800" />
            <div className="w-full h-3 rounded bg-slate-800/60" />
            <div className="w-2/3 h-3 rounded bg-slate-800/60" />
            <div className="pt-4 border-t border-slate-800/60 flex justify-between">
              <div className="w-20 h-4 rounded bg-slate-800" />
              <div className="w-24 h-4 rounded bg-slate-800" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
