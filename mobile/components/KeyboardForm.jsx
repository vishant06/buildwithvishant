import { createContext, useCallback, useContext, useEffect, useRef } from "react";
import { Animated, Keyboard, ScrollView, TextInput, View } from "react-native";
import useKeyboardOverlap from "../hooks/useKeyboardOverlap.js";
import { scrollTargetFor } from "../utils/keyboard.js";

const RevealContext = createContext(() => {});

// Scrollable form area that shrinks by exactly what the keyboard covers, then scrolls the focused field into view.
// Use <FormInput> for its text fields so that moving between fields also scrolls.
export default function KeyboardForm({ children, contentContainerStyle }) {
  const keyboard = useKeyboardOverlap();
  const viewport = useRef(null);
  const scroller = useRef(null);
  const offset = useRef(0);
  const timer = useRef(null);

  const reveal = useCallback(() => {
    clearTimeout(timer.current);
    // wait for the layout to settle (the padding is animated)
    timer.current = setTimeout(() => {
      const input = TextInput.State.currentlyFocusedInput?.();
      if (!input?.measureInWindow) return;
      viewport.current?.measureInWindow((_x, viewTop, _w, height) => {
        input.measureInWindow((_ix, inputTop, _iw, inputHeight) => {
          const y = scrollTargetFor({ offset: offset.current, viewTop, viewBottom: viewTop + height, inputTop, inputBottom: inputTop + inputHeight });
          if (y !== null) scroller.current?.scrollTo({ y, animated: true });
        });
      });
    }, 80);
  }, []);

  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", reveal);
    return () => { show.remove(); clearTimeout(timer.current); };
  }, [reveal]);

  return (
    <RevealContext.Provider value={reveal}>
      <Animated.View ref={keyboard.ref} onLayout={keyboard.onLayout} collapsable={false} style={{ flex: 1, paddingBottom: keyboard.paddingBottom }}>
        <View ref={viewport} collapsable={false} style={{ flex: 1 }}>
          <ScrollView
            ref={scroller}
            onLayout={reveal}
            onScroll={(event) => { offset.current = event.nativeEvent.contentOffset.y; }}
            scrollEventThrottle={16}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={contentContainerStyle}
          >
            {children}
          </ScrollView>
        </View>
      </Animated.View>
    </RevealContext.Provider>
  );
}

export function FormInput({ onFocus, ...props }) {
  const reveal = useContext(RevealContext);
  return <TextInput {...props} onFocus={(event) => { reveal(); onFocus?.(event); }} />;
}
