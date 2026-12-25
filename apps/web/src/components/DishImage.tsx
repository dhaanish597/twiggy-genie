import { useState } from "react";
import { Utensils } from "lucide-react";
import { foodImage } from "../lib/food";

export function DishImage({ name, className }: { name: string; className: string }) {
  const src = foodImage(name);
  const [failed, setFailed] = useState<string>();
  return (
    <div className={`overflow-hidden bg-orange-50 ${className}`}>
      {src && failed !== src ? (
        <img
          alt={`${name}, illustrative`}
          src={src}
          loading="lazy"
          decoding="async"
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
          onError={() => setFailed(src)}
        />
      ) : (
        <div className="flex h-full items-center justify-center text-brand-dark">
          <Utensils size={22} />
        </div>
      )}
    </div>
  );
}
