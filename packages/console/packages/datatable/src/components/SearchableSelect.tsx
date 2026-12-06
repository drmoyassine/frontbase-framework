import {listMessage} from '@frontbase/types';
import React, { useState, useMemo, useRef, useEffect } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '../lib/utils';

interface SearchableSelectProps {
    label?:string;
    labels?:Record<string,string>;
    value: string;
    onChange: (value: string) => void;
    options: { label: string; value: string }[];
    placeholder?: string;
    className?: string;
    disabled?: boolean;
}

/**
 * Dropdown select with embedded search functionality
 */
export function SearchableSelect({
    label,labels,
    value,
    onChange,
    options,
    placeholder = 'Select...',
    className,
    disabled = false,
}: SearchableSelectProps) {
    const message=(key:Parameters<typeof listMessage>[1],values:Record<string,string|number>={})=>listMessage({_localeLabels:labels},key,values);
    const [isOpen, setIsOpen] = useState(false);
    const [search, setSearch] = useState('');
    const containerRef = useRef<HTMLDivElement>(null);

    // Close on outside click
    useEffect(() => {
        const handleClickOutside = (e: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
                setIsOpen(false);
                setSearch('');
            }
        };

        if (isOpen) {
            document.addEventListener('mousedown', handleClickOutside);
        }
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [isOpen]);

    const filteredOptions = useMemo(() => {
        if (!search) return options;
        const lowerSearch = search.toLowerCase();
        return options.filter(
            (opt) =>
                opt.label.toLowerCase().includes(lowerSearch) ||
                opt.value.toLowerCase().includes(lowerSearch)
        );
    }, [options, search]);

    const selectedLabel = options.find((opt) => opt.value === value)?.label || placeholder;

    return (
        <div ref={containerRef} onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();setIsOpen(false);containerRef.current?.querySelector('button')?.focus();}}} className={cn('relative', className)}>
            <button
                type="button" aria-label={label} aria-expanded={isOpen}
                onClick={() => !disabled && setIsOpen(!isOpen)}
                disabled={disabled}
                className={cn(
                    'w-full px-3 py-2 rounded-md border border-input bg-background text-sm text-left',
                    'focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2',
                    'flex items-center justify-between',
                    disabled && 'opacity-50 cursor-not-allowed'
                )}
            >
                <span className={value ? '' : 'text-muted-foreground'}>{selectedLabel}</span>
                <ChevronDown className="h-4 w-4 text-muted-foreground" />
            </button>

            {isOpen && (
                <div className="absolute z-50 mt-1 w-full min-w-[200px] rounded-md border border-input bg-background shadow-lg">
                    <div className="p-2 border-b border-input">
                        <input
                            type="text"
                            aria-label={message('searchPlaceholder')} value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder={message('searchPlaceholder')}
                            className="w-full px-2 py-1.5 rounded border border-input bg-background text-sm focus:outline-none focus:ring-1 focus:ring-ring"
                            autoFocus
                        />
                    </div>
                    <div className="max-h-[200px] overflow-y-auto">
                        <button type="button"
                            className="w-full text-start px-3 py-2 text-sm cursor-pointer hover:bg-muted text-muted-foreground"
                            onClick={() => {
                                onChange('');
                                setIsOpen(false);
                                setSearch('');
                            }}
                        >
                            {message('all')}
                        </button>
                        {filteredOptions.map((opt) => (
                            <button type="button"
                                key={opt.value}
                                className={cn(
                                    'w-full text-start px-3 py-2 text-sm cursor-pointer hover:bg-muted',
                                    opt.value === value && 'bg-primary/10 text-primary'
                                )}
                                onClick={() => {
                                    onChange(opt.value);
                                    setIsOpen(false);
                                    setSearch('');
                                }}
                            >
                                {opt.label}
                            </button>
                        ))}
                        {filteredOptions.length === 0 && (
                            <div className="px-3 py-4 text-sm text-muted-foreground text-center">
                                {message('noResults')}
                            </div>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
