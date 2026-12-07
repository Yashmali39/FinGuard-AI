import { SearchIcon } from "./Icons";

export const SearchInput = ({
  id,
  label = "Search",
  value,
  onChange,
  placeholder = "Search...",
  className = "",
}) => {
  return (
    <div className={`relative ${className}`}>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <SearchIcon className="w-4 h-4 text-[#78716C] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
      <input
        id={id}
        type="search"
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        className="w-full pl-9 pr-3 py-2 bg-[#FAF8F6] border border-[#E7E2DE] rounded-lg text-sm text-[#1F1B19] placeholder-[#78716C] focus:bg-white focus:border-[#620902] focus:outline-none transition-colors"
      />
    </div>
  );
};
