import * as React from "react";
import {
  Platform,
  TextInput,
  type TextInputSelectionChangeEvent,
} from "react-native";

export type NativeTextInputHandle = React.ComponentRef<typeof TextInput>;
export type NativeTextInputProps = React.ComponentProps<typeof TextInput> &
  React.RefAttributes<NativeTextInputHandle>;

/**
 * Hitung posisi kursor baru pada string `formatted` agar jumlah karakter bermakna
 * (selain pemisah ribuan '.') di sebelah kiri kursor tetap sama seperti saat user mengetik.
 */
function mapCursorAfterFormat(rawText: string, rawCursor: number, formatted: string): number {
  const clamped = Math.max(0, Math.min(rawCursor, rawText.length));
  let significantBefore = 0;
  for (let i = 0; i < clamped; i++) {
    const ch = rawText[i];
    if (ch !== "." && ch !== " ") significantBefore += 1;
  }
  if (significantBefore === 0) return 0;

  let seen = 0;
  for (let i = 0; i < formatted.length; i++) {
    const ch = formatted[i];
    if (ch !== "." && ch !== " ") {
      seen += 1;
      if (seen === significantBefore) {
        return i + 1;
      }
    }
  }
  return formatted.length;
}

/**
 * Drop-in replacement untuk `TextInput` React Native yang mengatasi dua bug kursor:
 * 1. Android Fabric + IME composing: tidak mengirim prop `value` balik di setiap keystroke
 *    agar edit di tengah teks tidak menimpa karakter di depan.
 * 2. Input angka/harga berformat ribuan (Web & Android): mempertahankan posisi kursor di tengah
 *    saat `onChangeText` memformat teks (mis. `1.250.000` -> hapus `5` -> `12|0.000`).
 */
export function NativeTextInput({
  ref,
  value,
  defaultValue,
  onChangeText,
  onSelectionChange,
  ...props
}: NativeTextInputProps) {
  const isAndroidControlled = Platform.OS === "android" && value !== undefined;
  const innerRef = React.useRef<NativeTextInputHandle | null>(null);
  const lastNativeTextRef = React.useRef<string>(value ?? defaultValue ?? "");
  const lastSelectionRef = React.useRef<number>((value ?? defaultValue ?? "").length);
  const pendingEditRef = React.useRef<{ rawText: string; rawCursor: number } | null>(null);
  const inFlightTextsRef = React.useRef<string[]>([]);
  const [androidDefaultValue] = React.useState(() => value);

  // Web: kembalikan posisi kursor tepat setelah React menerapkan `value` yang telah diformat
  React.useLayoutEffect(() => {
    if (Platform.OS !== "web" || value === undefined) return;
    const pending = pendingEditRef.current;
    pendingEditRef.current = null;
    if (!pending || pending.rawText === value) return;

    const node = innerRef.current as unknown as HTMLInputElement | HTMLTextAreaElement | null;
    if (!node || typeof node.setSelectionRange !== "function") return;
    if (typeof document !== "undefined" && document.activeElement !== node) return;

    const nextPos = mapCursorAfterFormat(pending.rawText, pending.rawCursor, value);
    try {
      node.setSelectionRange(nextPos, nextPos);
    } catch {
      // Abaikan untuk tipe input tertentu yang tidak mendukung setSelectionRange
    }
  }, [value]);

  // Android: sinkronkan teks hanya jika `value` berbeda dari native EditText (prefill, reset, atau format angka)
  React.useEffect(() => {
    if (!isAndroidControlled) return;
    const next = value ?? "";
    const pending = pendingEditRef.current;

    if (next === lastNativeTextRef.current) {
      pendingEditRef.current = null;
      inFlightTextsRef.current = [];
      return;
    }

    // Abaikan commit state lama dari ketikan sebelumnya saat user mengetik cepat
    const staleIdx = inFlightTextsRef.current.indexOf(next);
    if (staleIdx !== -1) {
      inFlightTextsRef.current = inFlightTextsRef.current.slice(staleIdx + 1);
      return;
    }

    pendingEditRef.current = null;
    inFlightTextsRef.current = [];
    lastNativeTextRef.current = next;
    if (pending) {
      const nextPos = mapCursorAfterFormat(pending.rawText, pending.rawCursor, next);
      lastSelectionRef.current = nextPos;
      innerRef.current?.setNativeProps({
        text: next,
        selection: { start: nextPos, end: nextPos },
      });
    } else {
      innerRef.current?.setNativeProps({ text: next });
    }
  }, [isAndroidControlled, value]);

  const setMergedRef = React.useCallback(
    (node: NativeTextInputHandle | null) => {
      innerRef.current = node;
      if (typeof ref === "function") {
        ref(node);
      } else if (ref && "current" in ref) {
        ref.current = node;
      }
    },
    [ref],
  );

  const handleSelectionChange = React.useCallback(
    (e: TextInputSelectionChangeEvent) => {
      const start = e?.nativeEvent?.selection?.start;
      if (typeof start === "number") {
        lastSelectionRef.current = start;
      }
      onSelectionChange?.(e);
    },
    [onSelectionChange],
  );

  const handleChangeText = React.useCallback(
    (text: string) => {
      let rawCursor = text.length;
      if (Platform.OS === "web") {
        const node = innerRef.current as unknown as HTMLInputElement | HTMLTextAreaElement | null;
        if (node && typeof node.selectionStart === "number") {
          rawCursor = node.selectionStart;
        }
      } else if (isAndroidControlled) {
        const prevText = lastNativeTextRef.current;
        const delta = text.length - prevText.length;
        rawCursor = Math.max(0, Math.min(text.length, lastSelectionRef.current + delta));
        lastNativeTextRef.current = text;
        lastSelectionRef.current = rawCursor;
        const queue = inFlightTextsRef.current;
        queue.push(text);
        if (queue.length > 25) queue.shift();
      }

      pendingEditRef.current = { rawText: text, rawCursor };
      onChangeText?.(text);
    },
    [isAndroidControlled, onChangeText],
  );

  return (
    <TextInput
      ref={setMergedRef}
      {...props}
      value={isAndroidControlled ? undefined : value}
      defaultValue={isAndroidControlled ? androidDefaultValue : defaultValue}
      onSelectionChange={handleSelectionChange}
      onChangeText={handleChangeText}
    />
  );
}
