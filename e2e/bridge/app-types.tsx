// What TypeScript has to say of the lines, in React: nothing.
import { useRef } from 'react';
import { AparteClient, type AparteSidebar } from '@aparte/core/all';
import { defineSidebar } from '@aparte/core/elements';
import { AparteOption as OptionClass, optionElement, selectElement, setupAparteKit, type AparteSelect, type AparteSelectChangeDetail } from '@aparte/kit';
import { AparteChat, createAparteElement } from '@aparte/react';

const undo: () => void = setupAparteKit();
defineSidebar();
const Select = createAparteElement(selectElement);
const Option = createAparteElement(optionElement);

export function Page({ onPick }: { onPick: (value: AparteSelectChangeDetail['value']) => void }) {
    const list = useRef<AparteSelect>(null);
    return (
        <>
            <Select ref={list} searchable placeholder="Pick" onSelectChange={(detail) => onPick(detail.value ?? list.current?.value ?? '')}>
                <Option value="a">A</Option>
            </Select>
            <AparteChat />
        </>
    );
}
export const used: [typeof undo, typeof AparteClient, AparteSidebar | null, typeof OptionClass] = [undo, AparteClient, null, OptionClass];
