/**
 * Tailwind 静态构建配置（与 product-list-3 主站同一套构建方式，版本锁定 3.4.x）。
 * 区别：本项目是全新独立页面，没有 WordPress 样式污染，不需要 important: true。
 *
 * 重新生成命令（仓库根目录执行，或直接 npm run build:css）：
 *   npx -y tailwindcss@3.4.17 -c tailwind.config.js -i tailwind.input.css -o public/assets/tailwind.css --minify
 *
 * content 扫描 public 下所有 HTML：产品卡片由 JS 模板字符串渲染，
 * 类名以字面量存在于 HTML 文件中，一次扫描即可覆盖静态 + 动态全部类名。
 */
/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./public/**/*.html'],
  theme: {
    extend: {},
  },
  plugins: [],
};
