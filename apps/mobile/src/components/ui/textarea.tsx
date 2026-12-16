import * as React from "react";
import { cn } from "@/lib/utils";
import { colors } from "@/tokens";
import { Platform } from "react-native";
import { NativeTextInput, type NativeTextInputProps } from "./native-text-input";

function Textarea({
  className,
  multiline = true,
  numberOfLines = Platform.select({ web: 2, native: 8 }), // On web, numberOfLines also determines initial height. On native, it determines the maximum height.
  placeholderClassName,
  placeholderTextColor,
  ...props
}: NativeTextInputProps) {
  return (
    <NativeTextInput
      className={cn(
        "text-foreground border-input bg-background dark:bg-input/30 flex min-h-24 w-full rounded-md border px-3 py-2 text-base shadow-sm shadow-black/5 md:text-sm",
        Platform.select({
          web: "placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive field-sizing-content resize-y outline-none transition-[color,box-shadow] focus-visible:ring-[3px] disabled:cursor-not-allowed",
          native: "placeholder:text-muted-foreground/60",
        }),
        props.editable === false && "opacity-50",
        className,
      )}
      placeholderClassName={cn("text-muted-foreground", placeholderClassName)}
      placeholderTextColor={placeholderTextColor ?? colors.muted}
      multiline={multiline}
      numberOfLines={numberOfLines}
      textAlignVertical="top"
      {...props}
    />
  );
}

export { Textarea };
