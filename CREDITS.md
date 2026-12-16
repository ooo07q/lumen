# 出處 Credits

## 資料 Data

- [wordfreq](https://github.com/rspeer/wordfreq) 3.1.1 的英文、中文、日文、韓文詞頻表（`tools/wordfreq/`），© Robyn Speer，[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)。Lumen 只保留每百萬字至少出現一次的詞，並轉成純文字，用來判斷頁面名稱是不是也是常用詞。原始來源（Google Books Ngrams、Wikipedia、OpenSubtitles、SUBTLEX 等）和引用寫在 `tools/wordfreq/NOTICE.md`。
- [OpenCC](https://github.com/BYVoid/OpenCC) 的繁簡字表和台灣用詞表（`tools/t2s_chars.json`、`tools/zh_terms.json`），© Carbo Kuo（BYVoid）和 OpenCC 貢獻者，[Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0)。只取出用得到的部分，轉成 JSON。用詞表只留兩邊長度相同、Jev 判斷意思相同的詞，再去掉兩岸意思不同的詞。Lumen 只拿它來比對名稱和搜尋，例如輸入簡體也搜得到繁體，輸入「信息」也搜得到「資訊」，不會更改筆記內容。
