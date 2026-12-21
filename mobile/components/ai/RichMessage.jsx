import { Text, View } from "react-native";
import CodeBlock from "../CodeBlock.jsx";
import { splitIntoSegments } from "../../utils/markdown.js";

function Inline({ text }) {
  return String(text).split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g).map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**")) return <Text key={index} style={{ fontWeight: "700" }}>{part.slice(2, -2)}</Text>;
    if (part.startsWith("`") && part.endsWith("`")) return <Text key={index} style={{ fontFamily: "monospace", fontWeight: "600" }}>{part.slice(1, -1)}</Text>;
    if (part.startsWith("*") && part.endsWith("*")) return <Text key={index} style={{ fontStyle: "italic" }}>{part.slice(1, -1)}</Text>;
    return part;
  });
}

function Prose({ content, colors }) {
  const base = { color: colors.text, fontSize: 15, lineHeight: 23 };
  return (
    <View style={{ gap: 5 }}>
      {content.split("\n").map((line, index) => {
        const heading = line.match(/^\s*(#{1,6})\s+(.+)$/);
        const list = line.match(/^\s*([-*+]|\d+\.)\s+(.+)$/);
        if (!line.trim()) return <View key={index} style={{ height: 5 }} />;
        if (heading) return <Text key={index} selectable style={[base, { fontSize: heading[1].length < 3 ? 20 : 17, fontWeight: "800", marginTop: 7 }]}><Inline text={heading[2]} /></Text>;
        if (list) return (
          <View key={index} style={{ flexDirection: "row", gap: 8 }}>
            <Text style={[base, { color: colors.accentStrong, minWidth: 15 }]}>{/^\d/.test(list[1]) ? list[1] : "•"}</Text>
            <Text selectable style={[base, { flex: 1 }]}><Inline text={list[2]} /></Text>
          </View>
        );
        return <Text key={index} selectable style={base}><Inline text={line} /></Text>;
      })}
    </View>
  );
}

export default function RichMessage({ content, colors }) {
  return splitIntoSegments(content || "").map((segment, index) => segment.type === "code"
    ? <CodeBlock key={index} language={segment.language} content={segment.content} />
    : <Prose key={index} content={segment.content} colors={colors} />);
}
